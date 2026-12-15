// `make profile`: where the server spends its time in each scenario of
// tasks/task5/spec.md. The image runs with node's inspector open; the V8 CPU
// profiler is started and stopped around start-up and around each scenario, and
// the container's counters split the same time into node's CPU, its child
// processes' CPU (hledger, git) and waiting.
//
// The V8 profiler samples only node's main JavaScript thread: DuckDB's own threads
// and the hledger processes show there as idle. The counters cover them.
//
// Profiles are kept in perf/.data/runs/<run>/<scenario>.cpuprofile (open them in
// Chrome DevTools); the summary goes to perf/results/<sha>-<journal>-profile.{json,md}.
//
// Run: node perf/profile.ts [--journal 10y] [--iterations 10]
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs, promisify } from "node:util";
import {
  type CpuProfile,
  connectInspector,
  type Inspector,
  type ProfileSummary,
  summarize,
} from "./lib/inspector.ts";
import { journalDir, resultName } from "./lib/journal.ts";
import { record } from "./lib/record.ts";
import { json, k6, measured, save, sync, type Usage } from "./lib/scenarios.ts";
import { CPUS, MEMORY, startPerfServer } from "./lib/server.ts";
import { mb, ms } from "./lib/stats.ts";
import { RESULTS_DIR } from "./paths.ts";

const exec = promisify(execFile);
const { values: args } = parseArgs({
  options: {
    journal: { type: "string", default: "10y" },
    iterations: { type: "string", default: "10" },
  },
});
const iterations = Number(args.iterations);

let inspector: Inspector | null = null;
const startUsage = { at: 0 };
const server = await startPerfServer({
  name: `profile-${args.journal}`,
  journal: journalDir(args.journal),
  // The inspector waits for this script before the server runs, so start-up is
  // profiled from its first line. No health check: it would start a second node
  // with the same NODE_OPTIONS.
  env: { NODE_OPTIONS: "--inspect-wait=0.0.0.0:9229" },
  dockerArgs: ["--publish", "127.0.0.1::9229", "--no-healthcheck"],
  async beforeReady(container) {
    const { stdout } = await exec("docker", ["port", container, "9229/tcp"]);
    inspector = await connectInspector(stdout.trim().split("\n")[0] ?? "");
    await inspector.send("Profiler.enable");
    await inspector.send("Profiler.setSamplingInterval", { interval: 500 });
    await inspector.send("Profiler.start");
    startUsage.at = performance.now();
    await inspector.send("Runtime.runIfWaitingForDebugger");
  },
});
const cdp = inspector as Inspector | null;
if (!cdp) throw new Error("the inspector did not connect");

interface Profiled {
  id: string;
  label: string;
  usage: Usage;
  heapUsedBytes: number;
  profile: ProfileSummary;
}
const results: Profiled[] = [];

async function stopProfile(id: string): Promise<ProfileSummary> {
  const { profile } = await (cdp as Inspector).send<{ profile: CpuProfile }>("Profiler.stop");
  writeFileSync(join(server.dir, `${id}.cpuprofile`), JSON.stringify(profile));
  return summarize(profile);
}
async function heapUsed(): Promise<number> {
  const heap = await (cdp as Inspector).send<{ usedSize: number }>("Runtime.getHeapUsage");
  return heap.usedSize;
}

// Start-up: from the first line to /api/ready, with the first ingest.
const afterStart = await server.sample();
results.push({
  id: "L6",
  label: "Start-up to ready (first ingest)",
  usage: {
    wallMs: server.readyMs,
    containerCpuMs: afterStart.containerCpuMs,
    nodeCpuMs: afterStart.nodeCpuMs,
    childCpuMs: afterStart.childCpuMs,
    peakBytes: afterStart.containerPeakBytes,
    peakRssBytes: afterStart.nodeRssBytes,
  },
  heapUsedBytes: await heapUsed(),
  profile: await stopProfile("startup"),
});
console.log(`start-up: ${ms(server.readyMs)} ms`);

const version = (await json<{ sha: string }>(server, "/version")).body;
const recording = await record(server.baseUrl);
const recordingFile = join(server.dir, "recording.json");
writeFileSync(recordingFile, JSON.stringify(recording, null, 1));

const scenarios: Array<{ id: string; label: string; run: () => Promise<unknown> }> = [
  {
    id: "L1",
    label: `Open the dashboard (all time) ×${iterations}`,
    run: () => k6(server, recordingFile, "open", 1, iterations),
  },
  {
    id: "L3",
    label: `Open the dashboard (last year) ×${iterations}`,
    run: () => k6(server, recordingFile, "year", 1, iterations),
  },
  {
    id: "L3",
    label: `Unfold Exchange rates ×${iterations}`,
    run: () => k6(server, recordingFile, "rates", 1, iterations),
  },
  {
    id: "L4",
    label: `Drill into Spending ×${iterations}`,
    run: () => k6(server, recordingFile, "drill", 1, iterations),
  },
  {
    id: "L2",
    label: `Switch the main currency ×${iterations}`,
    run: () => k6(server, recordingFile, "currency", 1, iterations),
  },
  { id: "L5", label: "Save a journal file", run: () => save(server, 0) },
  { id: "L6", label: "Sync now after a push", run: () => sync(server, 0) },
];
// A save or a sync runs a whole ingest, which may need more memory than the container
// has; the kernel then kills the server. That ends the run and goes in the report.
let failure: string | null = null;
for (const [i, s] of scenarios.entries()) {
  // Caught: reports — a scenario that kills the server ends the run; the report says why.
  try {
    await cdp.send("Profiler.start");
    const { usage } = await measured(server, s.run);
    const profile = await stopProfile(`${i + 1}-${s.id}`);
    results.push({ id: s.id, label: s.label, usage, heapUsedBytes: await heapUsed(), profile });
    console.log(`${s.id} ${s.label}: ${ms(usage.wallMs)} ms`);
  } catch (error) {
    const state = await server.state();
    failure = `${s.id} ${s.label}: ${
      state.oomKilled
        ? `the server was killed for running out of memory (limit ${MEMORY})`
        : error instanceof Error
          ? error.message
          : String(error)
    }`;
    console.log(failure);
    break;
  }
}
cdp.close();
await server.stop();

// ---- Report ----

mkdirSync(RESULTS_DIR, { recursive: true });
const name = resultName(
  version.sha,
  args.journal,
  MEMORY === "4g" ? "profile" : `profile-${MEMORY}`,
);
writeFileSync(
  join(RESULTS_DIR, `${name}.json`),
  `${JSON.stringify({ sha: version.sha, journal: args.journal, measuredAt: new Date().toISOString(), limits: { cpus: CPUS, memory: MEMORY }, failure, results }, null, 1)}\n`,
);
const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
const row = (cols: Array<string | number>) => `| ${cols.join(" | ")} |`;
const lines = [
  `# Profile: ${args.journal} journal, commit ${version.sha.slice(0, 7)}`,
  "",
  `Measured by \`perf/profile.ts\` against the Docker image, limited to ${CPUS} CPUs and ${MEMORY}.`,
  "One run of each scenario. Times in ms. CPU columns are CPU time; their sum can exceed the wall time",
  "when work runs in parallel (hledger runs per currency at once; DuckDB uses threads).",
  "",
  "## CPU against waiting",
  "",
  ...(failure ? [`Stopped early: ${failure}.`, ""] : []),
  row([
    "#",
    "Scenario",
    "Wall",
    "node CPU",
    "hledger/git CPU",
    "Container CPU",
    "Waiting",
    "Heap used (MB)",
    "Container peak (MB)",
  ]),
  row(["---", "---", "---", "---", "---", "---", "---", "---", "---"]),
  ...results.map((r) =>
    row([
      r.id,
      r.label,
      ms(r.usage.wallMs),
      ms(r.usage.nodeCpuMs),
      ms(r.usage.childCpuMs),
      ms(r.usage.containerCpuMs),
      // Waiting: wall time in which no core of the container was busy, at best.
      ms(Math.max(0, r.usage.wallMs - r.usage.containerCpuMs / Number(CPUS))),
      mb(r.heapUsedBytes),
      mb(r.usage.peakBytes),
    ]),
  ),
  "",
  ...results.flatMap((r) => [
    `## ${r.id} ${r.label}: node's main thread`,
    "",
    row(["Area", "Self time", "Share"]),
    row(["---", "---", "---"]),
    ...r.profile.areas.slice(0, 8).map((a) => row([a.area, ms(a.ms), pct(a.share)])),
    "",
    row(["Function", "Where", "Self time", "Share"]),
    row(["---", "---", "---", "---"]),
    ...r.profile.functions
      .slice(0, 10)
      .map((f) => row([`\`${f.name}\``, `\`${f.where}\``, ms(f.ms), pct(f.share)])),
    "",
  ]),
];
writeFileSync(join(RESULTS_DIR, `${name}.md`), lines.join("\n"));
console.log(`wrote perf/results/${name}.md; profiles in ${server.dir}`);
