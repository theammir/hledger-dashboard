// Records what the web app asks the server for in each read scenario of
// tasks/task5/spec.md, by driving the real page in Chromium (Playwright). k6 then
// replays exactly these requests (perf/k6/replay.js), so the load is the one a
// browser makes: the same widgets, ranges, buckets and repeated tiles.
//
// Widget ids differ between servers, so a recording belongs to the server it was
// made on; perf/load.ts records and replays on the same one.
import { chromium, type Page, type Request } from "@playwright/test";

export interface RecordedRequest {
  method: string;
  /** Path and query, e.g. /api/widgets/<id>/data. */
  path: string;
  body: string | null;
  /** A readable name for per-request percentiles: the widget's title, or the path. */
  name: string;
}

export interface Recording {
  /** L1: the dashboard opened on its default range (all time). */
  open: RecordedRequest[];
  /** L3: the same widgets over the last full year. */
  year: RecordedRequest[];
  /** L3: the folded Exchange rates section opened: daily rates of every currency, all time. */
  rates: RecordedRequest[];
  /** L4: a click on the largest Spending slice: the tiles that follow its variable. */
  drill: RecordedRequest[];
  /** L2: the main currency switched to USD: the save and the revalued tiles. */
  currency: RecordedRequest[];
}

/**
 * The API requests `action` causes. Waits until none is in flight for `quietMs`:
 * Playwright's "networkidle" fires once per document, and the page changes range and
 * currency without loading a new one.
 */
async function collect(
  page: Page,
  titles: Map<string, string>,
  action: () => Promise<void>,
  quietMs = 1000,
) {
  const seen: RecordedRequest[] = [];
  let inFlight = 0;
  let lastChange = performance.now();
  const isApi = (r: Request) => {
    const path = new URL(r.url()).pathname;
    return path.startsWith("/api/") && !path.startsWith("/api/events");
  };
  const onRequest = (r: Request) => {
    if (!isApi(r)) return;
    inFlight++;
    lastChange = performance.now();
    const url = new URL(r.url());
    const id = /^\/api\/widgets\/([^/]+)\/data$/.exec(url.pathname)?.[1];
    seen.push({
      method: r.method(),
      path: url.pathname + url.search,
      body: r.postData(),
      name:
        (id && titles.get(id)) ?? `${r.method()} ${url.pathname.replace(/[0-9a-f-]{36}/g, ":id")}`,
    });
  };
  const onDone = (r: Request) => {
    if (!isApi(r)) return;
    inFlight--;
    lastChange = performance.now();
  };
  page.on("request", onRequest);
  page.on("requestfinished", onDone);
  page.on("requestfailed", onDone);
  await action();
  while (inFlight > 0 || performance.now() - lastChange < quietMs) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  page.off("request", onRequest);
  page.off("requestfinished", onDone);
  page.off("requestfailed", onDone);
  return seen;
}

export async function record(baseUrl: string): Promise<Recording> {
  const dashboard = (await (await fetch(`${baseUrl}/api/dashboard`)).json()) as {
    widgets: Array<{ id: string; definition: { title: string } }>;
  };
  const titles = new Map(dashboard.widgets.map((w) => [w.id, w.definition.title]));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const settle = () => collect(page, titles, async () => {});
    const open = await collect(page, titles, async () => {
      await page.goto(`${baseUrl}/`);
    });
    const year = await collect(page, titles, async () => {
      await page.getByLabel("Range").selectOption("last-year");
    });
    await page.getByLabel("Range").selectOption("all");
    await settle();
    const ratesButton = page.locator("button.fold", {
      has: page.locator("h2", { hasText: "Exchange rates" }),
    });
    const rates = await collect(page, titles, async () => {
      await ratesButton.click();
    });
    await ratesButton.click();
    await settle();
    const drill = await collect(page, titles, async () => {
      // As in tests/e2e/dashboard.spec.ts: the pie's largest slice, just clockwise
      // of 12 o'clock.
      const spending = page
        .locator(".tile")
        .filter({ has: page.locator("h3", { hasText: /^Spending/ }) });
      const canvas = spending.locator("canvas").first();
      const box = await canvas.boundingBox();
      if (!box) throw new Error("the Spending chart has no canvas");
      const r = (Math.min(box.width, box.height) / 2) * 0.45;
      const angle = (10 * Math.PI) / 180;
      await canvas.click({
        position: {
          x: box.width * 0.26 + r * Math.sin(angle),
          y: box.height * 0.5 - r * Math.cos(angle),
        },
      });
    });
    // Back from the drill, as the user would, and to all time again.
    await page
      .locator(".tile")
      .filter({ has: page.locator("h3", { hasText: /^Spending/ }) })
      .getByRole("button", { name: "← back" })
      .click();
    await settle();
    await page.getByLabel("Range").selectOption("all");
    await settle();
    const currency = await collect(page, titles, async () => {
      await page.getByLabel("Currency").selectOption("USD");
    });
    // Back to the main currency the other scenarios measure in.
    await page.getByLabel("Currency").selectOption("UAH");
    await settle();
    return { open, year, rates, drill, currency };
  } finally {
    await browser.close();
  }
}
