import { fileURLToPath } from "node:url";
import { loadAccountsConfig } from "../../src/adapters/config/accounts.ts";
import { createDuckDbCache } from "../../src/adapters/duckdb/cache.ts";
import { createEchartsDrawer } from "../../src/adapters/echarts/draw.ts";
import { createFsRepo } from "../../src/adapters/fs/repo.ts";
import { createMemoryEvents } from "../../src/adapters/memory/events.ts";
import { createMemoryState } from "../../src/adapters/memory/state.ts";
import { createStubPrices } from "../../src/adapters/stub/prices.ts";
import { ingest } from "../../src/app/ingest.ts";
import { syncOnce } from "../../src/app/sync.ts";
import { createUseCases } from "../../src/app/use-cases.ts";
import { createSyncRunner } from "../../src/jobs/sync-runner.ts";
import type { Deps } from "../../src/ports/deps.ts";
import { fixedClock } from "./clock.ts";
import { sharedLedger } from "./ledger.ts";

export async function createTestDeps(): Promise<Deps> {
  const accounts = loadAccountsConfig();
  const clock = fixedClock("2026-01-15");
  const deps: Deps = {
    accounts,
    clock,
    ledger: sharedLedger,
    draw: createEchartsDrawer(),
    cache: await createDuckDbCache(),
    state: createMemoryState({ clock, defaultCurrency: accounts.defaultCurrency }),
    repo: await createFsRepo({
      source: fileURLToPath(new URL("../../fixtures/journal/", import.meta.url)),
      main: "main.journal",
    }),
    prices: createStubPrices({ "USDUAH=X": "41.50", "EURUAH=X": "45.10", VOO: "500" }),
    events: createMemoryEvents(),
    sync: { trigger: () => ({ running: false }) },
    inference: null,
  };
  deps.sync = createSyncRunner({
    clock,
    run: () => syncOnce(deps),
    record: (run) => deps.state.recordSyncRun(run),
  });
  await ingest(deps);
  await createUseCases(deps).widgets.seedPresets();
  return deps;
}
