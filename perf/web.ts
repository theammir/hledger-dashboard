// `make lighthouse`: the page in a browser (L7 of tasks/task5/spec.md). Starts the
// image on a journal and measures the dashboard with:
//   - Lighthouse (desktop preset), `--runs` times: performance score, FCP, LCP, TBT,
//     CLS, Speed Index, and the bytes the page loads;
//   - web-vitals in Chromium (Playwright), `--runs` times: LCP, CLS and INP of a
//     user who opens the page, switches the range, drills into Spending and
//     switches the currency. Lighthouse loads the page only, so it has no INP.
// Optionally, PAGESPEED_URL=<url> adds one PageSpeed Insights run of that page,
// e.g. staging.
// Results: perf/results/<sha>-<journal>-web.{json,md}.
//
// Run: node perf/web.ts [--journal 10y] [--runs 5]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { chromium, type Page } from "@playwright/test";
import lighthouse from "lighthouse";
import desktop from "lighthouse/core/config/desktop-config.js";
import { journalDir, resultName } from "./lib/journal.ts";
import { json } from "./lib/scenarios.ts";
import { startPerfServer } from "./lib/server.ts";
import { ms, percentile } from "./lib/stats.ts";
import { RESULTS_DIR } from "./paths.ts";

const require = createRequire(import.meta.url);
const { values: args } = parseArgs({
  options: {
    journal: { type: "string", default: "10y" },
    runs: { type: "string", default: "5" },
  },
});
const runs = Number(args.runs);

const AUDITS = {
  "first-contentful-paint": "FCP",
  "largest-contentful-paint": "LCP",
  "total-blocking-time": "TBT",
  "cumulative-layout-shift": "CLS",
  "speed-index": "Speed Index",
  interactive: "TTI",
  "total-byte-weight": "Bytes loaded",
} as const;
type Lab = Record<keyof typeof AUDITS | "score", number>;

async function lighthouseRun(url: string): Promise<Lab> {
  // Lighthouse drives a Chromium that Playwright starts with a debugging port.
  const port = 9300 + Math.floor(Math.random() * 500);
  const browser = await chromium.launch({ args: [`--remote-debugging-port=${port}`] });
  try {
    const result = await lighthouse(
      url,
      { port, output: "json", logLevel: "error", onlyCategories: ["performance"] },
      desktop,
    );
    const lhr = result?.lhr;
    if (!lhr) throw new Error("Lighthouse returned no report");
    const lab = { score: (lhr.categories.performance?.score ?? 0) * 100 } as Lab;
    for (const id of Object.keys(AUDITS) as Array<keyof typeof AUDITS>) {
      lab[id] = lhr.audits[id]?.numericValue ?? Number.NaN;
    }
    return lab;
  } finally {
    await browser.close();
  }
}

interface Vitals {
  LCP: number;
  CLS: number;
  INP: number;
  /** The interaction INP picked, from web-vitals' attribution. */
  inpTarget: string;
}

/** Waits until no API request is in flight for `quietMs`. */
async function quiet(page: Page, quietMs = 1000) {
  let inFlight = 0;
  let last = performance.now();
  const on = () => {
    inFlight++;
    last = performance.now();
  };
  const off = () => {
    inFlight--;
    last = performance.now();
  };
  page.on("request", on);
  page.on("requestfinished", off);
  page.on("requestfailed", off);
  while (inFlight > 0 || performance.now() - last < quietMs) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  page.off("request", on);
  page.off("requestfinished", off);
  page.off("requestfailed", off);
}

async function vitalsRun(url: string): Promise<Vitals> {
  // The IIFE build sets a `webVitals` global; the package does not export its path.
  const dist = dirname(require.resolve("web-vitals"));
  const script = readFileSync(join(dist, "web-vitals.attribution.iife.js"), "utf8");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(`${script}
      window.__vitals = {};
      const keep = (m) => { window.__vitals[m.name] = { value: m.value, target: m.attribution?.interactionTarget ?? "" }; };
      webVitals.onLCP(keep, { reportAllChanges: true });
      webVitals.onCLS(keep, { reportAllChanges: true });
      webVitals.onINP(keep, { reportAllChanges: true });`);
    await page.goto(url);
    await quiet(page);
    // The interactions of L2–L4, by mouse and keyboard as a user makes them.
    await page.getByLabel("Range").selectOption("last-year");
    await quiet(page);
    await page.getByLabel("Range").selectOption("all");
    await quiet(page);
    const spending = page
      .locator(".tile")
      .filter({ has: page.locator("h3", { hasText: /^Spending/ }) });
    const canvas = spending.locator("canvas").first();
    const box = await canvas.boundingBox();
    if (box) {
      const r = (Math.min(box.width, box.height) / 2) * 0.45;
      await canvas.click({
        position: {
          x: box.width * 0.26 + r * Math.sin(0.17),
          y: box.height * 0.5 - r * Math.cos(0.17),
        },
      });
      await quiet(page);
    }
    await page.getByLabel("Currency").selectOption("USD");
    await quiet(page);
    await page.getByLabel("Currency").selectOption("UAH");
    await quiet(page);
    // web-vitals reports the final values when the page is hidden.
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const v = (await page.evaluate("window.__vitals")) as Record<
      string,
      { value: number; target: string }
    >;
    return {
      LCP: v.LCP?.value ?? Number.NaN,
      CLS: v.CLS?.value ?? 0,
      INP: v.INP?.value ?? Number.NaN,
      inpTarget: v.INP?.target ?? "",
    };
  } finally {
    await browser.close();
  }
}

async function pageSpeed(url: string) {
  const api = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=desktop&category=performance`;
  const response = await fetch(api);
  if (!response.ok) return { error: `PageSpeed answered ${response.status}` };
  const body = (await response.json()) as {
    lighthouseResult: {
      categories: { performance: { score: number } };
      audits: Record<string, { numericValue?: number }>;
    };
    loadingExperience?: { overall_category?: string };
  };
  const lab: Record<string, number> = {
    score: body.lighthouseResult.categories.performance.score * 100,
  };
  for (const id of Object.keys(AUDITS))
    lab[id] = body.lighthouseResult.audits[id]?.numericValue ?? Number.NaN;
  return { lab, field: body.loadingExperience?.overall_category ?? "no field data" };
}

// ---- Run ----

const server = await startPerfServer({
  name: `web-${args.journal}`,
  journal: journalDir(args.journal),
});
const version = (await json<{ sha: string }>(server, "/version")).body;
const url = `${server.baseUrl}/`;
const labs: Lab[] = [];
const vitals: Vitals[] = [];
try {
  for (let r = 0; r < runs; r++) {
    labs.push(await lighthouseRun(url));
    vitals.push(await vitalsRun(url));
    console.log(
      `run ${r + 1}: score ${labs.at(-1)?.score}, LCP ${ms(labs.at(-1)?.["largest-contentful-paint"] ?? 0)} ms, INP ${ms(vitals.at(-1)?.INP ?? 0)} ms`,
    );
  }
} finally {
  await server.stop();
}
const staging = process.env.PAGESPEED_URL
  ? { url: process.env.PAGESPEED_URL, ...(await pageSpeed(process.env.PAGESPEED_URL)) }
  : null;

// ---- Report ----

mkdirSync(RESULTS_DIR, { recursive: true });
const name = resultName(version.sha, args.journal, "web");
writeFileSync(
  join(RESULTS_DIR, `${name}.json`),
  `${JSON.stringify({ sha: version.sha, journal: args.journal, measuredAt: new Date().toISOString(), labs, vitals, staging }, null, 1)}\n`,
);
const row = (cols: Array<string | number>) => `| ${cols.join(" | ")} |`;
const fmt = (id: string, n: number) =>
  id === "cumulative-layout-shift" || id === "CLS"
    ? n.toFixed(3)
    : id === "total-byte-weight"
      ? `${Math.round(n / 1024)} KiB`
      : id === "score"
        ? String(Math.round(n))
        : `${ms(n)} ms`;
const lines = [
  `# Web: ${args.journal} journal, commit ${version.sha.slice(0, 7)}`,
  "",
  `Measured by \`perf/web.ts\`: the image's page on this machine, ${runs} runs each, Lighthouse with its desktop preset.`,
  "",
  "## Lighthouse (page load)",
  "",
  row(["Metric", "p50", "min", "max"]),
  row(["---", "---", "---", "---"]),
  ...(["score", ...Object.keys(AUDITS)] as Array<keyof Lab>).map((id) => {
    const values = labs.map((l) => l[id]);
    return row([
      id === "score" ? "Performance score" : AUDITS[id as keyof typeof AUDITS],
      fmt(id, percentile(values, 50)),
      fmt(id, Math.min(...values)),
      fmt(id, Math.max(...values)),
    ]);
  }),
  "",
  "## web-vitals (load, then range, drill and currency switches)",
  "",
  row(["Metric", "p50", "p95", "max"]),
  row(["---", "---", "---", "---"]),
  ...(["LCP", "CLS", "INP"] as const).map((m) => {
    const values = vitals.map((v) => v[m]);
    return row([
      m,
      fmt(m, percentile(values, 50)),
      fmt(m, percentile(values, 95)),
      fmt(m, Math.max(...values)),
    ]);
  }),
  "",
  `Slowest interaction (INP) was on: ${[...new Set(vitals.map((v) => `\`${v.inpTarget}\``))].join(", ")}.`,
  "",
  ...(staging
    ? [
        `## PageSpeed Insights: ${staging.url}`,
        "",
        "error" in staging
          ? String(staging.error)
          : [
              row(["Metric", "Value"]),
              row(["---", "---"]),
              ...Object.entries(staging.lab ?? {}).map(([id, n]) =>
                row([
                  id === "score" ? "Performance score" : AUDITS[id as keyof typeof AUDITS],
                  fmt(id, n),
                ]),
              ),
              "",
              `Field data (Chrome UX Report): ${staging.field}.`,
            ].join("\n"),
        "",
      ]
    : []),
];
writeFileSync(join(RESULTS_DIR, `${name}.md`), lines.join("\n"));
console.log(`wrote perf/results/${name}.md`);
