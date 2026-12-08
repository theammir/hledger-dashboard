import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createDuckDbCache } from "../src/adapters/duckdb/cache.ts";
import { createFsRepo } from "../src/adapters/fs/repo.ts";
import { createHledgerLedger } from "../src/adapters/hledger/ledger.ts";
import { createMemoryState } from "../src/adapters/memory/state.ts";
import { ingest } from "../src/app/ingest.ts";
import { parseAccountsConfig } from "../src/domain/roles.ts";
import { fixedClock } from "./support/clock.ts";
import { captureLogs } from "./support/logs.ts";

const accounts = parseAccountsConfig(
  JSON.parse(readFileSync(new URL("../config/accounts.json", import.meta.url), "utf8")),
);

async function depsFor(source: string) {
  const clock = fixedClock("2026-01-15");
  return {
    ledger: createHledgerLedger(),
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
  assert.ok(Number((await q("SELECT count(*) AS n FROM txn"))[0]?.n) > 300);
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

test("ingesting the same revision again is skipped unless forced", async () => {
  const deps = await depsFor(FIXTURE);
  await ingest(deps);
  assert.equal((await ingest(deps)).skipped, true);
  assert.equal((await ingest(deps, { force: true })).skipped, false);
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
