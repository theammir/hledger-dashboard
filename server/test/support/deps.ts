import { fileURLToPath } from "node:url";
import { loadAccountsConfig } from "../../src/adapters/config/accounts.ts";
import { createDuckDbCache } from "../../src/adapters/duckdb/cache.ts";
import { createFsRepo } from "../../src/adapters/fs/repo.ts";
import { createHledgerLedger } from "../../src/adapters/hledger/ledger.ts";
import { createMemoryEvents } from "../../src/adapters/memory/events.ts";
import { createMemoryState } from "../../src/adapters/memory/state.ts";
import { createStubPrices } from "../../src/adapters/stub/prices.ts";
import { ingest } from "../../src/app/ingest.ts";
import { syncOnce } from "../../src/app/sync.ts";
import { seedPresets } from "../../src/app/widgets.ts";
import { createSyncRunner } from "../../src/jobs/sync-runner.ts";
import type { Deps } from "../../src/ports/deps.ts";
import { fixedClock } from "./clock.ts";

export async function createTestDeps(): Promise<Deps> {
  const accounts = loadAccountsConfig();
  const clock = fixedClock("2026-01-15");
  const deps: Deps = {
    accounts,
    clock,
    ledger: createHledgerLedger(),
    cache: await createDuckDbCache(),
    state: createMemoryState({ clock, defaultCurrency: accounts.defaultCurrency }),
    repo: await createFsRepo({
      source: fileURLToPath(new URL("../../fixtures/journal/", import.meta.url)),
      main: "main.journal",
    }),
    prices: createStubPrices({ "USD/UAH": "41.50", "EUR/UAH": "45.10" }),
    events: createMemoryEvents(),
    sync: { trigger: () => ({ running: false }) },
  };
  deps.sync = createSyncRunner({
    clock,
    run: () => syncOnce(deps),
    record: (run) => deps.state.recordSyncRun(run),
  });
  await ingest(deps);
  await seedPresets(deps);
  return deps;
}
