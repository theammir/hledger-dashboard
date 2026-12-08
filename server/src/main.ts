// Composition root (ADR 0010): the only place that knows which adapters run.
// State, cache and the journal's git working copy live in DATA_DIR. Without
// JOURNAL_REMOTE, a local bare repository seeded from the test journal stands in
// for the remote. Prices are still a stub.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { loadAccountsConfig } from "./adapters/config/accounts.ts";
import { createDuckDbCache } from "./adapters/duckdb/cache.ts";
import { createDuckDbState } from "./adapters/duckdb/state.ts";
import { createGitRepo, seedBareRemote } from "./adapters/git/repo.ts";
import { createHledgerLedger } from "./adapters/hledger/ledger.ts";
import { createMemoryEvents } from "./adapters/memory/events.ts";
import { createStubPrices } from "./adapters/stub/prices.ts";
import { systemClock } from "./adapters/system-clock.ts";
import { ingest } from "./app/ingest.ts";
import { refreshPrices } from "./app/prices.ts";
import { syncOnce } from "./app/sync.ts";
import { seedPresets } from "./app/widgets.ts";
import { createApp } from "./app.ts";
import { startPolling } from "./jobs/poll-timer.ts";
import { startPriceTimer } from "./jobs/price-timer.ts";
import { createSyncRunner } from "./jobs/sync-runner.ts";
import { runProcess } from "./platform/context.ts";
import { log } from "./platform/log.ts";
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
const deps: Deps = {
  accounts,
  clock,
  ledger: createHledgerLedger(),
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
  prices: createStubPrices({
    "USD/UAH": "41.50",
    "EUR/UAH": "45.10",
    "EUR/USD": "1.09",
    "UAH/USD": "0.024",
  }),
  events: createMemoryEvents(),
  sync: { trigger: () => ({ running: false }) },
};
deps.sync = createSyncRunner({
  clock,
  run: () => syncOnce(deps),
  record: (run) => deps.state.recordSyncRun(run),
});

await runProcess("startup", async () => {
  await ingest(deps);
  await seedPresets(deps);
});
startPriceTimer({ refresh: () => refreshPrices(deps), intervalMs: 24 * 60 * 60 * 1000 });
// Catch up with pushes made while the server was down, then keep polling.
deps.sync.trigger("poll");
startPolling({
  sync: deps.sync,
  intervalMs: Number(process.env.SYNC_POLL_SECONDS ?? 300) * 1000,
});

const secret = process.env.SYNC_WEBHOOK_SECRET;
if (!secret) log.warn({ event: "webhook.off", reason: "SYNC_WEBHOOK_SECRET is not set" });
const webhook = secret ? { secret, branch } : null;

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: createApp(deps, { webhook }).fetch, port }, (info) => {
  log.info({ event: "server.listening", port: info.port });
});
