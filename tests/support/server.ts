// Starts the server under test (ADR 0030) on a fresh data directory, with a fresh
// journal remote and the fake pricehist, and waits until /api/ready answers (ADR 0034).
//
// TEST_TARGET=docker runs the Docker image (TEST_IMAGE, built by `pnpm test:all`);
// TEST_TARGET=host (the default) runs server/src/main.ts with this machine's Node,
// hledger and git, which is quicker while tests are being written. The tests only
// see a base URL, so they are the same for both.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";
import { REPO_ROOT } from "./paths.ts";
import { createRemote, type JournalRemote } from "./remote.ts";

const exec = promisify(execFile);

export const TARGET = process.env.TEST_TARGET === "docker" ? "docker" : "host";
export const IMAGE = process.env.TEST_IMAGE ?? "hledger-dashboard:test";
const FAKE_PRICEHIST = join(REPO_ROOT, "tests/support/fake-pricehist.mjs");

// The same for both targets: no polling, so a test decides when a sync runs, and no
// model provider (the assistant is left out of E2E, ADR 0030).
const SERVER_ENV = { SYNC_POLL_SECONDS: "0", AI_API_KEY: "", AI_MODEL: "" };

export interface RunningServer {
  readonly baseUrl: string;
  /** This run's directory under .test-run/: the remote, logs, clones. */
  dir: string;
  remote: JournalRemote;
  /** Stops the server and starts it again on the same data, as a redeploy would. */
  restart(): Promise<void>;
  /** The server's log lines so far, from its daily log files (ADR 0022). */
  logs(): Promise<Array<Record<string, unknown>>>;
  /** Stops the server and removes its data. */
  stop(): Promise<void>;
}

interface Instance {
  baseUrl: string;
  logs(): Promise<string>;
  stop(): Promise<void>;
}

interface Target {
  start(): Promise<Instance>;
  /** Removes what outlives a stopped instance (the Docker volume). */
  cleanup(): Promise<void>;
}

export async function startServer(name: string): Promise<RunningServer> {
  const dir = join(REPO_ROOT, ".test-run", `${name}-${Date.now()}`);
  mkdirSync(dir, { recursive: true });
  const remote = await createRemote(dir);
  const target = TARGET === "docker" ? dockerTarget(dir, remote) : hostTarget(dir, remote);
  let instance = await target.start();
  return {
    get baseUrl() {
      return instance.baseUrl;
    },
    dir,
    remote,
    async restart() {
      await instance.stop();
      instance = await target.start();
    },
    logs: async () =>
      (await instance.logs())
        .split("\n")
        .filter((line) => line.startsWith("{"))
        .map((line) => JSON.parse(line) as Record<string, unknown>),
    async stop() {
      await instance.stop();
      await target.cleanup();
    },
  };
}

function hostTarget(dir: string, remote: JournalRemote): Target {
  const data = join(dir, "data");
  return {
    async start() {
      const port = await freePort();
      const out = openSync(join(dir, "server.log"), "a");
      const child = spawn(process.execPath, [join(REPO_ROOT, "server/src/main.ts")], {
        env: {
          ...process.env,
          ...SERVER_ENV,
          DATA_DIR: data,
          JOURNAL_REMOTE: remote.path,
          PRICEHIST_BIN: FAKE_PRICEHIST,
          WEB_DIR: join(REPO_ROOT, "web/dist"),
          PORT: String(port),
        },
        stdio: ["ignore", out, out],
      });
      const baseUrl = `http://127.0.0.1:${port}`;
      await waitForReady(baseUrl, async () =>
        child.exitCode === null ? null : `exited with ${child.exitCode}, see ${dir}/server.log`,
      );
      return {
        baseUrl,
        logs: async () => {
          const logs = join(data, "logs");
          return readdirSync(logs)
            .sort()
            .map((file) => readFileSync(join(logs, file), "utf8"))
            .join("\n");
        },
        stop: () => stopChild(child),
      };
    },
    cleanup: async () => {},
  };
}

function dockerTarget(dir: string, remote: JournalRemote): Target {
  const volume = `hledger-dashboard-test-${Date.now()}`;
  let started = 0;
  // The remote is mounted from this machine and owned by another user than the
  // container's, which git refuses to push to unless the directory is marked safe.
  // Only global or system config may do that, and a push to a local path drops
  // GIT_CONFIG_COUNT, so the setting comes in a global config file.
  const gitconfig = join(dir, "gitconfig");
  writeFileSync(gitconfig, "[safe]\n\tdirectory = *\n");
  const env = {
    ...SERVER_ENV,
    JOURNAL_REMOTE: "/remote.git",
    PRICEHIST_BIN: "/fake/pricehist",
    GIT_CONFIG_GLOBAL: "/test/gitconfig",
  };
  return {
    async start() {
      const container = `${volume}-${++started}`;
      await docker([
        "run",
        "--detach",
        "--name",
        container,
        "--publish",
        "127.0.0.1::8787",
        "--volume",
        `${volume}:/data`,
        "--volume",
        `${remote.path}:/remote.git`,
        "--volume",
        `${FAKE_PRICEHIST}:/fake/pricehist:ro`,
        "--volume",
        `${gitconfig}:/test/gitconfig:ro`,
        ...Object.entries(env).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
        IMAGE,
      ]);
      const address = (await docker(["port", container, "8787/tcp"])).split("\n")[0];
      const baseUrl = `http://${address}`;
      await waitForReady(baseUrl, async () => {
        const state = await docker(["inspect", "--format", "{{.State.Status}}", container]);
        if (state === "running") return null;
        return `${state}:\n${await docker(["logs", "--tail", "40", container])}`;
      });
      return {
        baseUrl,
        logs: () => docker(["exec", container, "sh", "-c", "cat /data/logs/*.jsonl"]),
        async stop() {
          // The container's output is kept with the run, to read after a failure.
          const { stdout, stderr } = await exec("docker", ["logs", container], {
            maxBuffer: 64 * 1024 * 1024,
          });
          writeFileSync(join(dir, `${container}.log`), stdout + stderr);
          await docker(["rm", "--force", container]);
        },
      };
    },
    cleanup: async () => {
      await docker(["volume", "rm", "--force", volume]);
    },
  };
}

async function docker(args: string[]): Promise<string> {
  const { stdout } = await exec("docker", args, { maxBuffer: 64 * 1024 * 1024 });
  return stdout.trim();
}

/** Polls /api/ready until it answers 200; `failed` says why to stop waiting. */
async function waitForReady(
  baseUrl: string,
  failed: () => Promise<string | null>,
  timeoutMs = 120_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const reason = await failed();
    if (reason) throw new Error(`The server did not start: ${reason}`);
    const ok = await fetch(`${baseUrl}/api/ready`).then(
      (response) => response.ok,
      // Caught: the server is not listening yet; try again.
      () => false,
    );
    if (ok) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`The server at ${baseUrl} did not get ready (/api/ready) in ${timeoutMs} ms`);
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    child.once("exit", () => resolve());
    child.kill("SIGTERM");
  });
}
