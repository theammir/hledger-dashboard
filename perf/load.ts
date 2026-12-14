// `make load`: the load scenarios of tasks/task5/spec.md against the Docker image on
// one journal, repeated, with percentiles, CPU against waiting, and memory.
//
//   L6  start-up: `docker run` to /api/ready, which includes the first ingest
//   L1  open the dashboard (all time)      L3  the same over the last year
//   L4  drill into Spending                L2  switch the main currency
//   L5  save a journal file (commit, check, ingest), then open the dashboard
//   L6  Sync now after someone else's push
//
// Read scenarios (L1–L4) are recorded from the real page (perf/lib/record.ts) and
// replayed with k6; each runs `--repeats` times with `--iterations` actions, at one
// user and at `--users` in parallel. Write scenarios (L5, L6) run one at a time from
// here, `--repeats` times. Results: perf/results/<sha>-<journal>-load.{json,md}.
//
// Run: node perf/load.ts [--journal 10y] [--repeats 5] [--iterations 20] [--users 4]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { journalDir, resultName } from "./lib/journal.ts";
import { record } from "./lib/record.ts";
import {
  fromLogs,
  json,
  type K6Run,
  k6,
  measured,
  save,
  sync,
  type Usage,
} from "./lib/scenarios.ts";
import { CPUS, MEMORY, type PerfServer, startPerfServer } from "./lib/server.ts";
import { cell, mb, ms, percentile, type Spread, spread } from "./lib/stats.ts";
import { RESULTS_DIR } from "./paths.ts";

const { values: args } = parseArgs({
  options: {
    journal: { type: "string", default: "10y" },
    repeats: { type: "string", default: "5" },
    iterations: { type: "string", default: "20" },
    users: { type: "string", default: "4" },
  },
});
const repeats = Number(args.repeats);
const iterations = Number(args.iterations);
const users = Number(args.users);

// ---- Run ----

const journal = journalDir(args.journal);
const startup: Usage[] = [];
const readyMs: number[] = [];
console.log(`journal ${args.journal}: ${repeats} start-ups`);
// Start-up is measured on fresh servers; the last one stays up for the scenarios.
let server: PerfServer | null = null;
for (let r = 0; r < repeats; r++) {
  await server?.stop();
  server = await startPerfServer({ name: `load-${args.journal}`, journal });
  const after = await server.sample();
  readyMs.push(server.readyMs);
  startup.push({
    wallMs: server.readyMs,
    containerCpuMs: after.containerCpuMs,
    nodeCpuMs: after.nodeCpuMs,
    childCpuMs: after.childCpuMs,
    peakBytes: after.containerPeakBytes,
    peakRssBytes: after.nodeRssBytes,
  });
  console.log(`  ready in ${ms(server.readyMs)} ms, peak ${mb(after.containerPeakBytes)} MB`);
}
if (!server) throw new Error("no server");
const version = (await json<{ sha: string }>(server, "/version")).body;
const dashboard = (
  await json<{ widgets: Array<{ id: string; definition: { title: string } }> }>(
    server,
    "/api/dashboard",
  )
).body;
const titles = new Map(dashboard.widgets.map((w) => [w.id, w.definition.title]));

console.log("recording the page's requests");
const recording = await record(server.baseUrl);
const recordingFile = join(server.dir, "recording.json");
writeFileSync(recordingFile, JSON.stringify(recording, null, 1));

const steps = [
  { id: "L1", step: "open", label: "Open the dashboard (all time)", parallel: true },
  { id: "L3", step: "year", label: "Open the dashboard (last year)", parallel: true },
  { id: "L3", step: "rates", label: "Unfold Exchange rates (daily, all time)", parallel: true },
  { id: "L4", step: "drill", label: "Drill into Spending", parallel: true },
  // Each switch saves the setting with its version; parallel switches would conflict.
  { id: "L2", step: "currency", label: "Switch the main currency", parallel: false },
] as const;
const read: Array<{ id: string; label: string; vus: number; requests: number; runs: K6Run[] }> = [];
for (const s of steps) {
  for (const vus of s.parallel ? [1, users] : [1]) {
    const runs: K6Run[] = [];
    for (let r = 0; r < repeats; r++) {
      runs.push(await k6(server, recordingFile, s.step, vus, iterations));
    }
    const p50 = spread(runs.map((x) => x.action.p50));
    console.log(`${s.id} ${s.step} ×${vus}: p50 ${cell(p50)} ms`);
    read.push({ id: s.id, label: s.label, vus, requests: recording[s.step].length, runs });
  }
}

// A write runs a whole ingest, which may need more memory than the container has.
// The kernel then kills the server; that is a result too, so it is reported, not thrown.
let writeFailure: string | null = null;
async function failure(error: unknown, on: PerfServer): Promise<string> {
  const state = await on.state();
  if (state.oomKilled) return `the server was killed for running out of memory (limit ${MEMORY})`;
  if (!state.running) return `the server exited with code ${state.exitCode}`;
  return error instanceof Error ? error.message : String(error);
}
const saves: Array<{ ms: number; usage: Usage; openAfterMs: number }> = [];
const syncs: Array<{ ms: number; usage: Usage }> = [];
// Caught: reports — a failed write ends the write scenarios; the failure goes in the report.
try {
  for (let r = 0; r < repeats; r++) {
    const { result, usage } = await measured(server, () => save(server, r));
    const openAfter = await k6(server, recordingFile, "open", 1, 1);
    saves.push({ ms: result, usage, openAfterMs: openAfter.action.p50 });
    console.log(`L5 save: ${ms(result)} ms`);
  }
  for (let r = 0; r < repeats; r++) {
    const { result, usage } = await measured(server, () => sync(server, r));
    syncs.push({ ms: result, usage });
    console.log(`L6 sync: ${ms(result)} ms`);
  }
} catch (error) {
  writeFailure = await failure(error, server);
  console.log(`write scenarios stopped: ${writeFailure}`);
}

const logs = fromLogs(await server.logs(), titles);
await server.stop();

// ---- Report ----

const result = {
  sha: version.sha,
  journal: args.journal,
  measuredAt: new Date().toISOString(),
  limits: { cpus: CPUS, memory: MEMORY },
  repeats,
  iterations,
  users,
  startup: { readyMs: spread(readyMs), runs: startup },
  read,
  saves,
  syncs,
  writeFailure,
  logs,
};
mkdirSync(RESULTS_DIR, { recursive: true });
// Runs with another memory limit than the default keep their own report.
const name = resultName(version.sha, args.journal, MEMORY === "4g" ? "load" : `load-${MEMORY}`);
writeFileSync(join(RESULTS_DIR, `${name}.json`), `${JSON.stringify(result, null, 1)}\n`);

const cpuShare = (u: Usage[]) => {
  if (u.length === 0) return "–";
  const wall = u.reduce((s, x) => s + x.wallMs, 0);
  const cpu = u.reduce((s, x) => s + x.containerCpuMs, 0);
  const node = u.reduce((s, x) => s + x.nodeCpuMs, 0);
  const child = u.reduce((s, x) => s + x.childCpuMs, 0);
  return `${((cpu / wall) * 100).toFixed(0)}% (node ${((node / wall) * 100).toFixed(0)}%, hledger/git ${((child / wall) * 100).toFixed(0)}%)`;
};
const peak = (u: Usage[]) =>
  u.length === 0
    ? "–"
    : `${mb(Math.max(...u.map((x) => x.peakBytes)))} / ${mb(Math.max(...u.map((x) => x.peakRssBytes)))}`;
const row = (cols: Array<string | number>) => `| ${cols.join(" | ")} |`;
/** The spread of `values`, or why there are none. */
const cellOf = (values: number[]) =>
  values.length > 0 ? cell(spread(values)) : `failed: ${writeFailure ?? "no runs"}`;
const p = (runs: K6Run[], k: "p50" | "p95" | "p99"): Spread => spread(runs.map((x) => x.action[k]));
const lines = [
  `# Load: ${args.journal} journal, commit ${version.sha.slice(0, 7)}`,
  "",
  `Measured ${result.measuredAt} by \`perf/load.ts\` against the Docker image, limited to ${CPUS} CPUs and ${MEMORY}.`,
  `Each cell: median over ${repeats} runs (min–max, coefficient of variation). Times in ms.`,
  "CPU is the container's CPU time over wall time; 100% is one core busy. The rest of the wall time is waiting.",
  "Memory: container peak / node resident peak, MB.",
  "",
  "## Read scenarios (k6 replays of the page's requests)",
  "",
  row(["#", "Scenario", "Users", "Requests", "p50", "p95", "p99", "CPU", "Memory", "Failed"]),
  row(["---", "---", "---", "---", "---", "---", "---", "---", "---", "---"]),
  ...read.map((r) =>
    row([
      r.id,
      r.label,
      r.vus,
      r.requests,
      cell(p(r.runs, "p50")),
      cell(p(r.runs, "p95")),
      cell(p(r.runs, "p99")),
      cpuShare(r.runs.map((x) => x.usage)),
      peak(r.runs.map((x) => x.usage)),
      r.runs.reduce((s, x) => s + x.failed, 0),
    ]),
  ),
  "",
  "## Write scenarios and start-up",
  "",
  row(["#", "Scenario", "Time", "CPU", "Memory"]),
  row(["---", "---", "---", "---", "---"]),
  row([
    "L6",
    "Start-up to ready (first ingest)",
    cell(spread(readyMs)),
    cpuShare(startup),
    peak(startup),
  ]),
  row([
    "L5",
    "Save a journal file",
    cellOf(saves.map((s) => s.ms)),
    cpuShare(saves.map((s) => s.usage)),
    peak(saves.map((s) => s.usage)),
  ]),
  row([
    "L5",
    "Open the dashboard right after a save",
    cellOf(saves.map((s) => s.openAfterMs)),
    "",
    "",
  ]),
  row([
    "L6",
    "Sync now after a push",
    cellOf(syncs.map((s) => s.ms)),
    cpuShare(syncs.map((s) => s.usage)),
    peak(syncs.map((s) => s.usage)),
  ]),
  row(["", "Ingest alone (server log)", cell(spread(logs.ingests)), "", ""]),
  "",
  "## Where an ingest spends its time (server log, every ingest of the last server)",
  "",
  row(["Stage", "Time"]),
  row(["---", "---"]),
  row([
    "Read the journal (hledger print, accounts, commodities, prices)",
    cell(spread(logs.stages.map((s) => s.readMs))),
  ]),
  row([
    "Daily rates (hledger bal -D --value, one run per currency)",
    cell(spread(logs.stages.map((s) => s.ratesMs))),
  ]),
  row([
    "Write the cache (DuckDB appenders and swap)",
    cell(spread(logs.stages.map((s) => s.replaceMs))),
  ]),
  "",
  row(["hledger run", "Runs", "p50", "p95"]),
  row(["---", "---", "---", "---"]),
  ...Object.entries(logs.hledger)
    .sort(([, a], [, b]) => b.p50 - a.p50)
    .map(([args, t]) => row([`\`${args}\``, t.count, ms(t.p50), ms(t.p95)])),
  "",
  "## Per request, L1 at one user (k6, median of the runs' percentiles)",
  "",
  row(["Request", "p50", "p95", "p99", "DuckDB query p50 (server log)"]),
  row(["---", "---", "---", "---", "---"]),
  ...Object.entries(read.find((r) => r.id === "L1" && r.vus === 1)?.runs[0]?.perRequest ?? {})
    .map(([name]) => {
      const runs = read.find((r) => r.id === "L1" && r.vus === 1)?.runs ?? [];
      const of = (k: "p50" | "p95" | "p99") =>
        ms(
          percentile(
            runs.map((x) => x.perRequest[name]?.[k] ?? 0),
            50,
          ),
        );
      return {
        name,
        p50: Number(of("p50")),
        cols: [name, of("p50"), of("p95"), of("p99"), ms(logs.queries[name]?.p50 ?? Number.NaN)],
      };
    })
    .sort((a, b) => b.p50 - a.p50)
    .map((x) => row(x.cols)),
  "",
];
writeFileSync(join(RESULTS_DIR, `${name}.md`), lines.join("\n"));
console.log(`wrote perf/results/${name}.md`);
