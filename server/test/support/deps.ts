import { fileURLToPath } from "node:url";
import { loadAccountsConfig } from "../../src/adapters/config/accounts.ts";
import { createDuckDbCache } from "../../src/adapters/duckdb/cache.ts";
import { createEchartsDrawer } from "../../src/adapters/echarts/draw.ts";
import { createOptionDocs } from "../../src/adapters/echarts-docs/option-docs.ts";
import { createFsRepo } from "../../src/adapters/fs/repo.ts";
import { createMemoryEvents } from "../../src/adapters/memory/events.ts";
import { createMemoryState } from "../../src/adapters/memory/state.ts";
import { createStubPrices } from "../../src/adapters/stub/prices.ts";
import { createUseCases } from "../../src/app/use-cases.ts";
import type { Deps } from "../../src/ports/deps.ts";
import { fixedClock } from "./clock.ts";
import { sharedLedger, sharedRates } from "./ledger.ts";

/** The account roles in config/accounts.json, as main.ts loads them. */
export const testAccounts = loadAccountsConfig();

/** The use cases over `deps`, built the way main.ts builds them (ADR 0028). */
export const testUseCases = (deps: Deps) => createUseCases(deps, { accounts: testAccounts });

/** Test adapters over the test journal, ingested, with the preset widgets. */
export async function createTestDeps(): Promise<Deps> {
  const clock = fixedClock("2026-01-15");
  const deps: Deps = {
    clock,
    ledger: sharedLedger,
    rates: sharedRates,
    draw: createEchartsDrawer(),
    docs: createOptionDocs(),
    cache: await createDuckDbCache(),
    state: createMemoryState({ clock, defaultCurrency: testAccounts.defaultCurrency }),
    repo: await createFsRepo({
      source: fileURLToPath(new URL("../../fixtures/journal/", import.meta.url)),
      main: "main.journal",
    }),
    prices: createStubPrices({ "USDUAH=X": "41.50", "EURUAH=X": "45.10", VOO: "500" }),
    events: createMemoryEvents(),
    inference: null,
  };
  const app = testUseCases(deps);
  await app.ingest.run();
  await app.widgets.seedPresets();
  return deps;
}
