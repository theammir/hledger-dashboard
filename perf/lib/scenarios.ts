// The scenarios of tasks/task5/spec.md as functions, shared by `make load` and
// `make profile`: the k6 replay of a recorded page action, a save from the editor,
// and Sync now after another device's push. `measured` wraps any of them with the
// container's CPU and memory counters.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { promisify } from "node:util";
import { PERF_ROOT } from "../paths.ts";
import type { Counters, PerfServer } from "./server.ts";
import { percentile } from "./stats.ts";

const exec = promisify(execFile);

export interface Usage {
  wallMs: number;
  containerCpuMs: number;
  nodeCpuMs: number;
  childCpuMs: number;
  peakBytes: number;
  peakRssBytes: number;
}

/** Runs `fn` between two counter samples, with memory watched in between. */
export async function measured<T>(
  server: PerfServer,
  fn: () => Promise<T>,
): Promise<{ result: T; usage: Usage }> {
  const watch = server.watchMemory();
  const before: Counters = await server.sample();
  const started = performance.now();
  const result = await fn();
  const wallMs = performance.now() - started;
  const after = await server.sample();
  const peak = await watch.stop();
  return {
    result,
    usage: {
      wallMs,
      containerCpuMs: after.containerCpuMs - before.containerCpuMs,
      nodeCpuMs: after.nodeCpuMs - before.nodeCpuMs,
      childCpuMs: after.childCpuMs - before.childCpuMs,
      peakBytes: peak.containerBytes,
      peakRssBytes: peak.nodeRssBytes,
    },
  };
}

export interface K6Run {
  action: { p50: number; p95: number; p99: number; max: number; count: number };
  failed: number;
  perRequest: Record<string, { p50: number; p95: number; p99: number; count: number }>;
  usage: Usage;
}

export async function k6(
  server: PerfServer,
  recordingFile: string,
  step: string,
  vus: number,
  iterations: number,
): Promise<K6Run> {
  const summaryFile = join(server.dir, `k6-${step}-${vus}-${Date.now()}.json`);
  const { usage } = await measured(server, () =>
    exec(
      "k6",
      [
        "run",
        "--quiet",
        "-e",
        `BASE_URL=${server.baseUrl}`,
        "-e",
        `STEP=${step}`,
        "-e",
        `RECORDING=${recordingFile}`,
        "-e",
        `SUMMARY=${summaryFile}`,
        "-e",
        `VUS=${vus}`,
        "-e",
        `ITERATIONS=${iterations}`,
        join(PERF_ROOT, "k6", "replay.js"),
      ],
      { maxBuffer: 64 * 1024 * 1024 },
    ),
  );
  type Trend = { values: Record<string, number> };
  const summary = JSON.parse(readFileSync(summaryFile, "utf8")) as {
    metrics: Record<string, Trend>;
  };
  const trend = (name: string) => summary.metrics[name]?.values ?? {};
  const action = trend("action_duration");
  const perRequest: K6Run["perRequest"] = {};
  for (const [metric, { values }] of Object.entries(summary.metrics)) {
    const name = /^http_req_duration\{name:(.*)\}$/.exec(metric)?.[1];
    if (name) {
      perRequest[name] = {
        p50: values.med ?? 0,
        p95: values["p(95)"] ?? 0,
        p99: values["p(99)"] ?? 0,
        count: values.count ?? 0,
      };
    }
  }
  return {
    action: {
      p50: action.med ?? 0,
      p95: action["p(95)"] ?? 0,
      p99: action["p(99)"] ?? 0,
      max: action.max ?? 0,
      count: action.count ?? 0,
    },
    failed: trend("checks").fails ?? 0,
    perRequest,
    usage,
  };
}

/**
 * One JSON request, over node:http rather than fetch: fetch gives up on a response
 * that takes more than five minutes to start, and a save on the large journal can.
 */
export function json<T>(
  server: PerfServer,
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; body: T }> {
  return new Promise((resolve, reject) => {
    const request = http.request(
      `${server.baseUrl}${path}`,
      {
        method: init.method ?? "GET",
        headers: { "content-type": "application/json", ...init.headers },
      },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          text += chunk;
        });
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            body: (text ? JSON.parse(text) : null) as T,
          }),
        );
      },
    );
    request.on("error", reject);
    request.end(init.body);
  });
}

/** L5: one save of a journal file from the editor, as the page sends it. */
export async function save(server: PerfServer, n: number): Promise<number> {
  const file = "2025.journal";
  const read = await json<{ content: string; revision: string }>(
    server,
    `/api/journal/files/${file}`,
  );
  const started = performance.now();
  const saved = await json(server, `/api/journal/files/${file}`, {
    method: "PUT",
    headers: { "if-match": read.body.revision },
    body: JSON.stringify({ content: `${read.body.content}; perf save ${n}\n` }),
  });
  if (saved.status !== 200)
    throw new Error(`save answered ${saved.status}: ${JSON.stringify(saved.body)}`);
  return performance.now() - started;
}

/** L6: another device pushes a change, then Sync now runs until its run is recorded. */
export async function sync(server: PerfServer, n: number): Promise<number> {
  await server.remote.push(
    "2024.journal",
    (content) => `${content}; perf sync ${n}\n`,
    `perf sync ${n}`,
  );
  const newest = async () =>
    (await json<Array<{ processId: string; outcome: string }>>(server, "/api/sync/runs")).body[0];
  const before = (await newest())?.processId;
  const started = performance.now();
  const trigger = await json(server, "/api/sync", { method: "POST" });
  if (trigger.status !== 202) throw new Error(`sync answered ${trigger.status}`);
  // A run is listed once it has finished.
  for (;;) {
    const run = await newest();
    if (run && run.processId !== before) {
      if (run.outcome !== "ok") throw new Error(`sync ended ${run.outcome}`);
      return performance.now() - started;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/**
 * Server-side times from the log (LOG_LEVEL=debug): each ingest and its stages, each
 * hledger run by its arguments, and each widget query by widget.
 */
export function fromLogs(logs: Array<Record<string, unknown>>, titles: Map<string, string>) {
  const ingests = logs.filter((l) => l.event === "ingest.done").map((l) => Number(l.ms));
  const stages = logs
    .filter((l) => l.event === "ingest.stages")
    .map((l) => ({
      readMs: Number(l.readMs),
      ratesMs: Number(l.ratesMs),
      replaceMs: Number(l.replaceMs),
    }));
  const group = (event: string, key: (l: Record<string, unknown>) => string) => {
    const by = new Map<string, number[]>();
    for (const l of logs.filter((x) => x.event === event)) {
      by.set(key(l), [...(by.get(key(l)) ?? []), Number(l.ms)]);
    }
    return Object.fromEntries(
      [...by].map(([name, values]) => [
        name,
        {
          p50: percentile(values, 50),
          p95: percentile(values, 95),
          p99: percentile(values, 99),
          count: values.length,
        },
      ]),
    );
  };
  return {
    ingests,
    stages,
    hledger: group("hledger.run", (l) => String(l.args)),
    queries: group("widget.query", (l) => titles.get(String(l.widget)) ?? String(l.widget)),
  };
}
