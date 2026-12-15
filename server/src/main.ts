// Composition root (ADR 0010): the only place that knows which adapters run.
// State, cache and the journal's git working copy live in DATA_DIR. Without
// JOURNAL_REMOTE, a local bare repository seeded from the test journal stands in
// for the remote.
import { mkdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { loadAccountsConfig } from "./adapters/config/accounts.ts";
import { createDuckDbCache } from "./adapters/duckdb/cache.ts";
import { createDuckDbState } from "./adapters/duckdb/state.ts";
import { createEchartsDrawer } from "./adapters/echarts/draw.ts";
import { createOptionDocs } from "./adapters/echarts-docs/option-docs.ts";
import { createGitRepo, seedBareRemote } from "./adapters/git/repo.ts";
import { createHledgerLedger } from "./adapters/hledger/ledger.ts";
import { createHledgerRates } from "./adapters/hledger/rates.ts";
import { dailyLogFiles, teeSinks } from "./adapters/logs/daily-files.ts";
import { createMemoryEvents } from "./adapters/memory/events.ts";
import { createOpenAiCompatibleInference } from "./adapters/openai/inference.ts";
import { createPricehistFeed } from "./adapters/pricehist/feed.ts";
import { systemClock } from "./adapters/system-clock.ts";
import { createUseCases } from "./app/use-cases.ts";
import { createApp } from "./app.ts";
import { createServerApp, versionFrom } from "./http/web.ts";
import { startPolling } from "./jobs/poll-timer.ts";
import { startPriceTimer } from "./jobs/price-timer.ts";
import { createReadiness } from "./jobs/readiness.ts";
import { createSyncRunner } from "./jobs/sync-runner.ts";
import { runProcess } from "./platform/context.ts";
import { log, setLogSink } from "./platform/log.ts";
import type { Deps } from "./ports/deps.ts";

process.on("unhandledRejection", (error) => {
  log.fatal({ event: "process.unhandled_rejection", err: error });
  process.exit(1);
});
process.on("uncaughtException", (error) => {
  log.fatal({ event: "process.uncaught_exception", err: error });
  process.exit(1);
});

const accounts = loadAccountsConfig();
const clock = systemClock;
const dataDir = process.env.DATA_DIR ?? fileURLToPath(new URL("../.data/", import.meta.url));
mkdirSync(dataDir, { recursive: true });
setLogSink(teeSinks(process.stdout, dailyLogFiles({ dir: join(dataDir, "logs"), keepDays: 30 })));
const branch = process.env.JOURNAL_BRANCH ?? "main";
let remote = process.env.JOURNAL_REMOTE;
if (!remote) {
  remote = join(dataDir, "dev-remote.git");
  await seedBareRemote({
    source: fileURLToPath(new URL("../fixtures/journal/", import.meta.url)),
    bare: remote,
    branch,
  });
  log.warn({ event: "git.dev_remote", remote });
}
// Bring your own key (ADR 0020): any OpenAI-compatible API, OpenRouter by default.
const aiKey = process.env.AI_API_KEY;
const aiModel = process.env.AI_MODEL;
const inference =
  aiKey && aiModel
    ? createOpenAiCompatibleInference({
        baseUrl: process.env.AI_BASE_URL ?? "https://openrouter.ai/api/v1",
        apiKey: aiKey,
        model: aiModel,
      })
    : null;
if (inference) log.info({ event: "assistant.on", model: inference.model });
else log.warn({ event: "assistant.off", reason: "AI_API_KEY or AI_MODEL is not set" });
// Opening the state store runs step 1 of ADR 0034, the structure migrations.
const state = await createDuckDbState({
  path: join(dataDir, "state.duckdb"),
  clock,
  defaultCurrency: accounts.defaultCurrency,
});
const deps: Deps = {
  clock,
  ledger: createHledgerLedger(),
  // One hledger run per CPU the container may use: they are CPU-bound, and more at
  // once only adds memory (task 5, tasks/task5/bottlenecks.md).
  rates: createHledgerRates({ concurrency: availableParallelism() }),
  draw: createEchartsDrawer(),
  docs: createOptionDocs(),
  cache: await createDuckDbCache({ path: join(dataDir, "cache.duckdb") }),
  state,
  repo: await createGitRepo({
    remote,
    branch,
    dir: join(dataDir, "journal"),
    main: process.env.JOURNAL_MAIN ?? "main.journal",
    author: {
      name: process.env.JOURNAL_AUTHOR_NAME ?? "hledger dashboard",
      email: process.env.JOURNAL_AUTHOR_EMAIL ?? "dashboard@localhost",
    },
  }),
  prices: createPricehistFeed(),
  events: createMemoryEvents(),
  inference,
};
// ADR 0028: the use cases are built once over the adapters, then handed to the
// jobs and to http/.
const app = createUseCases(deps, { accounts });
const sync = createSyncRunner({
  clock,
  run: () => app.sync.once(),
  record: (run) => deps.state.recordSyncRun(run),
});

// Start-up in the steps of ADR 0034. Step 1 (structure migrations) ran when the
// state store opened, above; step 2 is the seed. Then the server listens, answering
// only /api/health, /api/ready and /version until the first ingest is done.
await runProcess("startup", () => app.widgets.seedPresets());
const readiness = createReadiness();

const secret = process.env.SYNC_WEBHOOK_SECRET;
if (!secret) log.warn({ event: "webhook.off", reason: "SYNC_WEBHOOK_SECRET is not set" });
const webhook = secret ? { secret, branch } : null;

const port = Number(process.env.PORT ?? 8787);
const api = createApp(app, { events: deps.events, sync, readiness, webhook });
// WEB_DIR: the built web app to serve next to the API (the Docker image sets it).
// Without it only the API is served, and the Vite dev server proxies /api to it.
const webDir = process.env.WEB_DIR;
const version = versionFrom(process.env.GIT_SHA);
const handler = createServerApp({ api, version, webDir });
const server = serve({ fetch: handler.fetch, port }, (info) => {
  log.info({ event: "server.listening", port: info.port, web: webDir ?? null, sha: version.sha });
});
// Docker stops a container with SIGTERM, and Node running as PID 1 ignores it unless
// there is a handler: `docker stop` would wait out its timeout and kill the process.
// A deploy (deploy/deploy.sh) stops the old container and then copies state.duckdb,
// so the store is closed here first, with its write-ahead log checkpointed.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    log.info({ event: "server.stopping", signal });
    server.close();
    state.close();
    process.exit(0);
  });
}

readiness.set("ingest", "running");
await runProcess("startup", () => app.ingest.run());
readiness.set("ingest", "done");
log.info({ event: "server.ready" });

startPriceTimer({ refresh: () => app.prices.refresh(), intervalMs: 24 * 60 * 60 * 1000 });
// Catch up with pushes made while the server was down, then keep polling.
sync.trigger("poll");
startPolling({
  sync,
  intervalMs: Number(process.env.SYNC_POLL_SECONDS ?? 300) * 1000,
});

// Steps 3 and 4 (data updates, indexes) run in the background; the server is already
// ready and stays so if one fails. A failed step is tried again on the next start.
readiness.set("data", "running");
readiness.set("index", "running");
void runProcess("startup", async () => {
  for (const result of await state.runDeferredMigrations()) {
    const step = result.step === "data" ? "data" : "index";
    if (result.ok) {
      readiness.set(step, "done");
      log.info({ event: "migrations.deferred", step, applied: result.applied });
    } else {
      readiness.set(step, "failed");
      log.error({ event: "migrations.deferred_failed", step, err: result.error });
    }
  }
})
  // Caught: logged — even a connection that cannot open must not stop a ready server.
  .catch((error: unknown) => {
    readiness.set("data", "failed");
    readiness.set("index", "failed");
    log.error({ event: "migrations.deferred_failed", err: error });
  });
