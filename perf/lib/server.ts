// Runs the Docker image on a journal for the measurements, the way staging runs it
// (tasks/task4/spec.md): the same image, a data volume, a journal remote, and the
// fake pricehist, so no request leaves the machine. The container gets fixed CPU and
// memory limits, so runs on different days compare.
//
// `sample()` reads the container's counters (cgroup v2 and /proc/1, where node runs
// as PID 1): CPU of the whole container, CPU of node itself, CPU of the processes
// node waited for (hledger, git), and memory. Wall time minus CPU time is waiting.
import { execFile, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { createRemote, type JournalRemote } from "../../tests/support/remote.ts";
import { REPO_ROOT, RUNS_DIR } from "../paths.ts";

const exec = promisify(execFile);
const FAKE_PRICEHIST = join(REPO_ROOT, "tests/support/fake-pricehist.mjs");
export const IMAGE = process.env.PERF_IMAGE ?? "hledger-dashboard:perf";
export const CPUS = process.env.PERF_CPUS ?? "2";
export const MEMORY = process.env.PERF_MEMORY ?? "4g";
/** Linux clock ticks per second, the unit of /proc/<pid>/stat CPU times. */
const TICKS = 100;

export interface Counters {
  at: number;
  /** CPU of everything in the container, in ms. */
  containerCpuMs: number;
  /** CPU of node, its own threads included (DuckDB runs in them), in ms. */
  nodeCpuMs: number;
  /** CPU of node's finished child processes (hledger, git), in ms. */
  childCpuMs: number;
  /** Memory of the container (cgroup memory.current), in bytes. */
  containerBytes: number;
  /** The highest container memory since it started (cgroup memory.peak), in bytes. */
  containerPeakBytes: number;
  /** Resident memory of node, in bytes. */
  nodeRssBytes: number;
}

export interface PerfServer {
  baseUrl: string;
  container: string;
  dir: string;
  remote: JournalRemote;
  /** Time from `docker run` to /api/ready answering 200. */
  readyMs: number;
  sample(): Promise<Counters>;
  /** Samples memory every `everyMs` until stopped; returns the highest values seen. */
  watchMemory(everyMs?: number): {
    stop(): Promise<{ containerBytes: number; nodeRssBytes: number }>;
  };
  logs(): Promise<Array<Record<string, unknown>>>;
  /** Whether the container still runs, and if not, whether the kernel killed it for memory. */
  state(): Promise<{ running: boolean; oomKilled: boolean; exitCode: number }>;
  /** Copies a file out of the data volume, e.g. cache.duckdb for EXPLAIN ANALYZE. */
  copyOut(path: string, to: string): Promise<void>;
  stop(): Promise<void>;
}

async function docker(args: string[]): Promise<string> {
  const { stdout } = await exec("docker", args, { maxBuffer: 256 * 1024 * 1024 });
  return stdout.trim();
}

const READ_COUNTERS =
  "/bin/cat /sys/fs/cgroup/cpu.stat; echo ---; /bin/cat /proc/1/stat; echo ---; " +
  "/bin/cat /sys/fs/cgroup/memory.current; echo ---; /bin/cat /proc/1/status; echo ---; " +
  "/bin/cat /sys/fs/cgroup/memory.peak 2>/dev/null || echo 0";

function parseCounters(text: string): Counters {
  const [cpu = "", stat = "", memory = "", status = "", peak = ""] = text.split("---\n");
  const usage = Number(/usage_usec (\d+)/.exec(cpu)?.[1] ?? 0);
  // Fields after the command name, which is in parentheses: utime is the 14th field.
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const tick = (i: number) => (Number(fields[i - 3] ?? 0) * 1000) / TICKS;
  const rss = Number(/VmRSS:\s+(\d+) kB/.exec(status)?.[1] ?? 0) * 1024;
  return {
    at: performance.now(),
    containerCpuMs: usage / 1000,
    nodeCpuMs: tick(14) + tick(15),
    childCpuMs: tick(16) + tick(17),
    containerBytes: Number(memory.trim()),
    containerPeakBytes: Number(peak.trim()),
    nodeRssBytes: rss,
  };
}

export async function startPerfServer(options: {
  name: string;
  journal: string;
  env?: Record<string, string>;
  /** More `docker run` options, e.g. a published inspector port. */
  dockerArgs?: string[];
  /** Runs once the container exists, before waiting for ready (to attach a profiler). */
  beforeReady?: (container: string) => Promise<void>;
  readyTimeoutMs?: number;
}): Promise<PerfServer> {
  const dir = join(RUNS_DIR, `${options.name}-${Date.now()}`);
  mkdirSync(dir, { recursive: true });
  const remote = await createRemote(dir, options.journal);
  const container = `hledger-dashboard-perf-${Date.now()}`;
  const volume = container;
  // As in tests/support/server.ts: the mounted remote belongs to another user.
  const gitconfig = join(dir, "gitconfig");
  writeFileSync(gitconfig, "[safe]\n\tdirectory = *\n");
  const env = {
    SYNC_POLL_SECONDS: "0",
    AI_API_KEY: "",
    AI_MODEL: "",
    JOURNAL_REMOTE: "/remote.git",
    PRICEHIST_BIN: "/fake/pricehist",
    GIT_CONFIG_GLOBAL: "/perf/gitconfig",
    // Per-stage times of each ingest and each hledger run (server/src/app/ingest.ts).
    LOG_LEVEL: "debug",
    ...options.env,
  };
  const started = performance.now();
  await docker([
    "run",
    "--detach",
    "--name",
    container,
    "--cpus",
    CPUS,
    "--memory",
    MEMORY,
    "--publish",
    "127.0.0.1::8787",
    "--volume",
    `${volume}:/data`,
    "--volume",
    `${remote.path}:/remote.git`,
    "--volume",
    `${FAKE_PRICEHIST}:/fake/pricehist:ro`,
    "--volume",
    `${gitconfig}:/perf/gitconfig:ro`,
    ...Object.entries(env).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
    ...(options.dockerArgs ?? []),
    IMAGE,
  ]);
  await options.beforeReady?.(container);
  const baseUrl = `http://${(await docker(["port", container, "8787/tcp"])).split("\n")[0]}`;
  const deadline = Date.now() + (options.readyTimeoutMs ?? 30 * 60_000);
  for (;;) {
    const ok = await fetch(`${baseUrl}/api/ready`).then(
      (r) => r.ok,
      // Caught: the server is not listening yet; try again.
      () => false,
    );
    if (ok) break;
    const state = await docker(["inspect", "--format", "{{.State.Status}}", container]);
    if (state !== "running" || Date.now() > deadline) {
      const tail = await docker(["logs", "--tail", "40", container]);
      await docker(["rm", "--force", container]);
      await docker(["volume", "rm", "--force", volume]);
      throw new Error(`The server did not get ready (${state}):\n${tail}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const readyMs = performance.now() - started;

  const sample = async () =>
    parseCounters(await docker(["exec", container, "/bin/sh", "-c", READ_COUNTERS]));

  return {
    baseUrl,
    container,
    dir,
    remote,
    readyMs,
    sample,
    watchMemory(everyMs = 100) {
      // One long-lived `docker exec` that prints the counters every `everyMs`:
      // starting a new exec for each sample would itself cost CPU in the container.
      const loop = `while :; do ${READ_COUNTERS}; echo ===; /bin/sleep ${everyMs / 1000}; done`;
      const child = spawn("docker", ["exec", container, "/bin/sh", "-c", loop]);
      const peak = { containerBytes: 0, nodeRssBytes: 0 };
      let buffer = "";
      child.stdout.on("data", (chunk: Buffer) => {
        buffer += chunk.toString();
        const parts = buffer.split("===\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          const c = parseCounters(part);
          peak.containerBytes = Math.max(peak.containerBytes, c.containerBytes);
          peak.nodeRssBytes = Math.max(peak.nodeRssBytes, c.nodeRssBytes);
        }
      });
      return {
        stop: () =>
          new Promise((resolve) => {
            child.once("exit", () => resolve(peak));
            child.kill();
          }),
      };
    },
    async logs() {
      // The container's output, not the log files in the volume: it can still be read
      // after the server was killed (for running out of memory, say).
      const { stdout } = await exec("docker", ["logs", container], {
        maxBuffer: 256 * 1024 * 1024,
      });
      return stdout
        .split("\n")
        .filter((line) => line.startsWith("{"))
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    },
    async state() {
      const out = await docker([
        "inspect",
        "--format",
        "{{.State.Running}} {{.State.OOMKilled}} {{.State.ExitCode}}",
        container,
      ]);
      const [running, oomKilled, exitCode] = out.split(" ");
      return {
        running: running === "true",
        oomKilled: oomKilled === "true",
        exitCode: Number(exitCode),
      };
    },
    async copyOut(path, to) {
      await docker(["cp", `${container}:${path}`, to]);
    },
    async stop() {
      const { stdout, stderr } = await exec("docker", ["logs", container], {
        maxBuffer: 256 * 1024 * 1024,
      });
      writeFileSync(join(dir, "container.log"), stdout + stderr);
      // A stop, not a kill: node writes its CPU profile on exit (perf/profile.ts).
      await docker(["stop", "--time", "60", container]);
      await docker(["rm", "--force", container]);
      await docker(["volume", "rm", "--force", volume]);
    },
  };
}
