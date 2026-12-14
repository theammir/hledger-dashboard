// Composition root (ADR 0010): the only place that knows which adapters run.
// State, cache and the journal's git working copy live in DATA_DIR. Without
// JOURNAL_REMOTE, a local bare repository seeded from the test journal stands in
// for the remote.
import { mkdirSync } from "node:fs";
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
const deps: Deps = {
  clock,
  ledger: createHledgerLedger(),
  draw: createEchartsDrawer(),
  docs: createOptionDocs(),
  cache: await createDuckDbCache({ path: join(dataDir, "cache.duckdb") }),
  state: await createDuckDbState({
    path: join(dataDir, "state.duckdb"),
    clock,
    defaultCurrency: accounts.defaultCurrency,
  }),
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

await runProcess("startup", async () => {
  await app.ingest.run();
  await app.widgets.seedPresets();
});
startPriceTimer({ refresh: () => app.prices.refresh(), intervalMs: 24 * 60 * 60 * 1000 });
// Catch up with pushes made while the server was down, then keep polling.
sync.trigger("poll");
startPolling({
  sync,
  intervalMs: Number(process.env.SYNC_POLL_SECONDS ?? 300) * 1000,
});

const secret = process.env.SYNC_WEBHOOK_SECRET;
if (!secret) log.warn({ event: "webhook.off", reason: "SYNC_WEBHOOK_SECRET is not set" });
const webhook = secret ? { secret, branch } : null;

const port = Number(process.env.PORT ?? 8787);
const api = createApp(app, { events: deps.events, sync, webhook });
// WEB_DIR: the built web app to serve next to the API (the Docker image sets it).
// Without it only the API is served, and the Vite dev server proxies /api to it.
const webDir = process.env.WEB_DIR;
const version = versionFrom(process.env.GIT_SHA);
const handler = createServerApp({ api, version, webDir });
serve({ fetch: handler.fetch, port }, (info) => {
  log.info({ event: "server.listening", port: info.port, web: webDir ?? null, sha: version.sha });
});
