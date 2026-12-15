import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createDuckDbCache } from "../src/adapters/duckdb/cache.ts";
import { createFsRepo } from "../src/adapters/fs/repo.ts";
import { createMemoryState } from "../src/adapters/memory/state.ts";
import { createIngest } from "../src/app/ingest.ts";
import { parseAccountsConfig } from "../src/domain/roles.ts";
import { fixedClock } from "./support/clock.ts";
import { sharedLedger, sharedRates } from "./support/ledger.ts";
import { captureLogs } from "./support/logs.ts";

/** One ingest over `deps` (ADR 0028); the queue of each is its own. */
const ingest = (deps: Parameters<typeof createIngest>[0]) => createIngest(deps).run();

const accounts = parseAccountsConfig(
  JSON.parse(readFileSync(new URL("../config/accounts.json", import.meta.url), "utf8")),
);

async function depsFor(source: string) {
  const clock = fixedClock("2026-01-15");
  return {
    ledger: sharedLedger,
    rates: sharedRates,
    cache: await createDuckDbCache(),
    repo: await createFsRepo({ source, main: "main.journal" }),
    state: createMemoryState({ clock, defaultCurrency: "UAH" }),
    clock,
    accounts,
  };
}

const FIXTURE = fileURLToPath(new URL("../fixtures/journal/", import.meta.url));

test("ingest loads the fixture with roles and daily rates for every currency", async () => {
  const deps = await depsFor(FIXTURE);
  const result = await ingest(deps);
  assert.equal(result.skipped, false);
  const q = async (sql: string) => (await deps.cache.query(sql, {})).rows;
  // 170 transactions in 2024.journal and 169 in 2025.journal.
  assert.equal(Number((await q("SELECT count(*) AS n FROM txn"))[0]?.n), 339);
  assert.deepEqual(await q("SELECT roles FROM account WHERE name = 'Assets:Bank:Savings'"), [
    { roles: ["asset", "cash", "savings"] },
  ]);
  assert.deepEqual(await q("SELECT DISTINCT currency FROM rate ORDER BY 1"), [
    { currency: "EUR" },
    { currency: "UAH" },
    { currency: "USD" },
  ]);
  assert.deepEqual(await q("SELECT max(date) AS d FROM rate"), [{ d: "2026-01-15" }]);
});

test("ingest is skipped only while the revision and the other inputs are the same", async () => {
  const deps = await depsFor(FIXTURE);
  assert.equal((await ingest(deps)).skipped, false);
  assert.equal((await ingest(deps)).skipped, true);

  await deps.state.addPendingPrices([
    { date: "2026-01-15", base: "USD", quote: "UAH", rate: "50" },
  ]);
  assert.equal((await ingest(deps)).skipped, false, "new pending prices change the rates");
  assert.equal((await ingest(deps)).skipped, true);

  const nextDay = { ...deps, clock: fixedClock("2026-01-16") };
  assert.equal((await ingest(nextDay)).skipped, false, "rates must reach the new day");
});

const rateTable = async (deps: Awaited<ReturnType<typeof depsFor>>) =>
  (
    await deps.cache.query(
      "SELECT date, commodity, currency, rate FROM rate ORDER BY date, commodity, currency",
      {},
    )
  ).rows;

test("a later ingest computes only the changed days, and the rates equal a fresh ingest", async () => {
  const deps = await depsFor(FIXTURE);
  await ingest(deps);
  const logs = captureLogs();
  // A new day and a pending price a few days back.
  const later = { ...deps, clock: fixedClock("2026-01-20") };
  await deps.state.addPendingPrices([
    { date: "2026-01-17", base: "USD", quote: "UAH", rate: "50" },
  ]);
  try {
    await ingest(later);
  } finally {
    logs.restore();
  }
  const done = logs.lines.find((l) => l.event === "ingest.done");
  assert.equal(done?.ratesKeptBefore, "2026-01-16", "kept up to the first day not cached");

  const fresh = { ...(await depsFor(FIXTURE)), clock: fixedClock("2026-01-20") };
  await fresh.state.addPendingPrices([
    { date: "2026-01-17", base: "USD", quote: "UAH", rate: "50" },
  ]);
  await ingest(fresh);
  assert.deepEqual(await rateTable(later), await rateTable(fresh));
});

test("a commodity without a price path is reported", async () => {
  const dir = mkdtempSync(join(tmpdir(), "norate-"));
  writeFileSync(
    join(dir, "main.journal"),
    "commodity UAH  ; kind: currency\n\n2025-01-01 * Gift\n    Assets:Cash  1 GOLD\n    Income:Gift  -1 GOLD\n\n2025-01-02 * Pay\n    Assets:Cash  5 UAH\n    Income:Salary\n",
  );
  const deps = await depsFor(dir);
  const logs = captureLogs();
  try {
    await ingest(deps);
  } finally {
    logs.restore();
  }
  const missing = logs.lines.filter((l) => l.event === "ingest.rate_missing");
  assert.deepEqual(
    missing.map((l) => [l.commodity, l.currency]),
    [["GOLD", "UAH"]],
  );
});
