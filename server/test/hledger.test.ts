import assert from "node:assert/strict";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createHledgerLedger } from "../src/adapters/hledger/ledger.ts";
import { createHledgerRates } from "../src/adapters/hledger/rates.ts";
import { UnavailableError, ValidationError } from "../src/domain/errors.ts";

const MAIN = fileURLToPath(new URL("../fixtures/journal/main.journal", import.meta.url));
const ledger = createHledgerLedger();

test("version and the included files", async () => {
  assert.match(await ledger.version(), /^\d+\.\d+/);
  const dir = dirname(MAIN);
  assert.deepEqual((await ledger.files(MAIN)).map((f) => relative(dir, f)).sort(), [
    "2024.journal",
    "2025.journal",
    "commodities.journal",
    "main.journal",
    "prices.journal",
  ]);
});

test("a missing binary is Unavailable", async () => {
  await assert.rejects(
    createHledgerLedger({ bin: "hledger-does-not-exist" }).version(),
    UnavailableError,
  );
});

test("snapshot maps transactions, amounts, tags and kinds", async () => {
  const snap = await ledger.snapshot(MAIN);
  // 170 transactions in 2024.journal and 169 in 2025.journal.
  assert.equal(snap.txns.length, 339);
  const salary = snap.txns.find((t) => t.description === "Salary");
  assert.equal(salary?.status, "cleared");
  assert.equal(salary?.sourceFile, "2024.journal");
  // The first Salary posting in 2024.journal.
  assert.equal(salary?.postings[0]?.amount, "91865");
  assert.ok(snap.txns.some((t) => t.status === "pending"));
  const buy = snap.txns.find((t) => t.description === "Buy VOO")?.postings[0];
  assert.equal(buy?.commodity, "VOO");
  assert.equal(buy?.costCommodity, "UAH");
  assert.ok(buy?.tags.some((tag) => tag.name === "kind" && tag.value === "asset"));
  const kinds = Object.fromEntries(snap.commodities.map((c) => [c.symbol, c.kind]));
  assert.deepEqual(kinds, { EUR: "currency", UAH: "currency", USD: "currency", VOO: "asset" });
  const precisions = Object.fromEntries(snap.commodities.map((c) => [c.symbol, c.precision]));
  assert.deepEqual(precisions, { EUR: 2, UAH: 2, USD: 2, VOO: 3 });
  const types = Object.fromEntries(snap.accounts.map((a) => [a.name, a.type]));
  assert.equal(types["Assets:Bank:Savings"], "C");
  assert.equal(types["Liabilities:Card"], "L");
});

test("amounts are copied as exact decimal strings, as hledger wrote them", async () => {
  // The fixture's transactions are whole numbers; these are not. A float on the way
  // would lose the cents of the large amount and the trailing zero of 0.10.
  const cases = [
    ["0.10 USD", "0.10", "USD"],
    ["10000000000000000.01 UAH", "10000000000000000.01", "UAH"],
    ["0.005 VOO", "0.005", "VOO"],
    ["-12.5 EUR", "-12.5", "EUR"],
  ] as const;
  const dir = mkdtempSync(join(tmpdir(), "amounts-"));
  const journal = cases
    .map(([amount], i) => `2025-01-0${i + 1} Case ${i}\n    Assets:Bank  ${amount}\n    Equity\n`)
    .join("\n");
  writeFileSync(join(dir, "main.journal"), journal);
  const snap = await ledger.snapshot(join(dir, "main.journal"));
  assert.deepEqual(
    snap.txns.map((t) => t.postings.map((p) => [p.amount, p.commodity])),
    cases.map(([, amount, commodity]) => [
      [amount, commodity],
      [amount.startsWith("-") ? amount.slice(1) : `-${amount}`, commodity],
    ]),
  );
});

test("rates of the journal's prices come from hledger's valuation, one row per day", async () => {
  const rates = createHledgerRates({ concurrency: 2 });
  const { rows } = await rates.update({
    prices: [
      ...(await ledger.prices(MAIN)),
      { date: "2025-06-20", base: "USD", quote: "UAH", rate: "99.5" },
    ],
    commodities: ["UAH", "USD", "VOO"],
    currencies: ["UAH"],
    from: "2025-06-01",
    to: "2025-06-30",
    previous: null,
  });
  const at = (commodity: string, date: string) =>
    rows.find((r) => r.commodity === commodity && r.date === date)?.rate;
  assert.equal(at("UAH", "2025-06-10"), 1);
  assert.equal(at("USD", "2025-06-25"), 99.5); // the pending price wins after its date
  // Valued through USD with the 2025-06-01 prices: 411.10 USD × 40.75 UAH.
  assert.equal(at("VOO", "2025-06-10"), 16752.325);
  assert.equal(rows.filter((r) => r.commodity === "UAH").length, 30);
});

test("a failed rates run is a ValidationError with hledger's message", async () => {
  const rates = createHledgerRates({ concurrency: 1 });
  await assert.rejects(
    rates.update({
      prices: [{ date: "2025-13-01", base: "USD", quote: "UAH", rate: "40" }],
      commodities: ["USD"],
      currencies: ["UAH"],
      from: "2025-06-01",
      to: "2025-06-02",
      previous: null,
    }),
    ValidationError,
  );
});

test("check reports the file and line, relative to the journal directory", async () => {
  const dir = mkdtempSync(join(tmpdir(), "broken-"));
  cpSync(fileURLToPath(new URL("../fixtures/journal/", import.meta.url)), dir, { recursive: true });
  writeFileSync(
    join(dir, "2025.journal"),
    "2025-01-01 broken\n    Assets:Cash  1 UAH\n    Assets:Cash  2 UAH\n",
  );
  await assert.rejects(ledger.check(join(dir, "main.journal")), (error: unknown) => {
    assert.ok(error instanceof ValidationError);
    assert.equal(error.details?.file, "2025.journal");
    assert.equal(error.details?.line, 1);
    assert.doesNotMatch(error.message, new RegExp(dir));
    return true;
  });
});
