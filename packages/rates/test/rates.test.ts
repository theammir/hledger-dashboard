import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import type { Price, RateRow, RatesRequest, RatesUpdate, RunHledger } from "../src/index.ts";
import { createRates } from "../src/index.ts";
import { csvFields, parseReport } from "../src/probe.ts";

/** The real hledger from the dev shell, journal on standard input. */
const hledger: RunHledger = (args, input) =>
  new Promise((resolve, reject) => {
    const child = execFile("hledger", [...args], { maxBuffer: 64 * 1024 * 1024 }, (error, out) =>
      error ? reject(error) : resolve(out),
    );
    child.stdin?.end(input);
  });

const PRICES: Price[] = [
  { date: "2025-06-01", base: "USD", quote: "UAH", rate: "40.75" },
  { date: "2025-06-01", base: "VOO", quote: "USD", rate: "411.10" },
  { date: "2025-06-01", base: "BTC", quote: "USD", rate: "88,430.1328125" },
  { date: "2025-06-10", base: "EUR", quote: "UAH", rate: "45.10" },
  { date: "2025-06-20", base: "USD", quote: "UAH", rate: "41.5" },
];

const at = (rows: RateRow[], commodity: string, currency: string, date: string) =>
  rows.find((r) => r.commodity === commodity && r.currency === currency && r.date === date)?.rate;

test("csvFields reads quoted fields and doubled quotes", () => {
  assert.deepEqual(csvFields('"account","2025-01-01"'), ["account", "2025-01-01"]);
  assert.deepEqual(csvFields('"probe:c0","1 ""AB1""",""'), ["probe:c0", '1 "AB1"', ""]);
});

test("parseReport keeps values in the currency and skips units with no price path", () => {
  const csv = [
    '"account","2025-01-01","2025-01-02"',
    '"probe:c0","1.500000 UAH","1.600000 UAH"',
    '"probe:c1","1 GOLD","2.000000 UAH"',
    '"Total:","3 UAH","4 UAH"',
    "",
  ].join("\n");
  assert.deepEqual(parseReport(csv, "UAH", ["USD", "GOLD"]), [
    { date: "2025-01-01", commodity: "USD", currency: "UAH", rate: 1.5 },
    { date: "2025-01-02", commodity: "USD", currency: "UAH", rate: 1.6 },
    { date: "2025-01-02", commodity: "GOLD", currency: "UAH", rate: 2 },
  ]);
});

test("runs at most `concurrency` hledger processes at once", async () => {
  let running = 0;
  let peak = 0;
  const fake: RunHledger = async () => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running--;
    return '"account"\n';
  };
  await createRates({ hledger: fake, concurrency: 2 }).update({
    prices: [],
    commodities: ["A"],
    currencies: ["A", "B", "C", "D", "E"],
    from: "2025-01-01",
    to: "2025-01-02",
    previous: null,
  });
  assert.equal(peak, 2);
});

test("a failed run fails the update and starts no further runs", async () => {
  let calls = 0;
  const failing: RunHledger = async () => {
    calls++;
    throw new Error("hledger: boom");
  };
  await assert.rejects(
    createRates({ hledger: failing, concurrency: 1 }).update({
      prices: [],
      commodities: ["A"],
      currencies: ["A", "B", "C"],
      from: "2025-01-01",
      to: "2025-01-02",
      previous: null,
    }),
    /boom/,
  );
  assert.equal(calls, 1);
});

test("rates come from hledger's valuation, through chains and reversed prices", async () => {
  const { rows, keep } = await createRates({ hledger, concurrency: 2 }).update({
    prices: PRICES,
    commodities: ["UAH", "USD", "VOO", "BTC", "GOLD"],
    currencies: ["UAH", "EUR"],
    from: "2025-06-01",
    to: "2025-06-30",
    previous: null,
  });
  assert.equal(keep, null);
  assert.equal(at(rows, "UAH", "UAH", "2025-06-10"), 1);
  assert.equal(at(rows, "USD", "UAH", "2025-06-19"), 40.75);
  assert.equal(at(rows, "USD", "UAH", "2025-06-20"), 41.5);
  // 411.10 USD × 40.75 UAH, through USD.
  assert.equal(at(rows, "VOO", "UAH", "2025-06-10"), 16752.325);
  // A grouped rate is read with `.` as the decimal mark.
  assert.equal(at(rows, "BTC", "UAH", "2025-06-01"), 88430.1328125 * 40.75);
  // EUR has no price before 2025-06-10; after it, UAH → EUR reverses EUR → UAH.
  assert.equal(at(rows, "UAH", "EUR", "2025-06-09"), undefined);
  assert.ok(Math.abs((at(rows, "UAH", "EUR", "2025-06-10") ?? 0) - 1 / 45.1) < 1e-15);
  assert.equal(rows.filter((r) => r.commodity === "GOLD").length, 0, "no price path, no rows");
  assert.equal(rows.filter((r) => r.commodity === "UAH" && r.currency === "UAH").length, 30);
});

/** What a cache would hold after applying `update` to `cached` (ADR 0036). */
function apply(cached: RateRow[], update: RatesUpdate): RateRow[] {
  const { keep } = update;
  const kept = keep
    ? cached.filter(
        (r) =>
          r.date < keep.before &&
          keep.commodities.includes(r.commodity) &&
          keep.currencies.includes(r.currency),
      )
    : [];
  return [...kept, ...update.rows];
}

const sorted = (rows: RateRow[]) =>
  rows
    .map((r) => `${r.date} ${r.commodity} ${r.currency} ${r.rate}`)
    .sort()
    .join("\n");

test("updating from a previous basis gives the same rates as computing them all", async () => {
  // A small deterministic walk through the edits a journal sees: a new day, an
  // edited old price, a price on a new day, a new commodity, a new currency, a
  // removed price, a reordered day.
  const rates = createRates({ hledger, concurrency: 4 });
  const steps: Array<(r: RatesRequest) => RatesRequest> = [
    (r) => ({ ...r, to: "2025-06-25" }),
    (r) => ({ ...r, prices: r.prices.map((p, i) => (i === 3 ? { ...p, rate: "46" } : p)) }),
    (r) => ({
      ...r,
      prices: [...r.prices, { date: "2025-06-15", base: "VOO", quote: "USD", rate: "420" }],
    }),
    (r) => ({ ...r, commodities: [...r.commodities, "EUR"] }),
    (r) => ({ ...r, currencies: [...r.currencies, "USD"], to: "2025-06-30" }),
    (r) => ({ ...r, prices: r.prices.filter((p) => p.date !== "2025-06-20") }),
    (r) => ({ ...r, prices: [r.prices[1], r.prices[0], ...r.prices.slice(2)] as Price[] }),
    // Two prices of one pair on one day: hledger takes the one it read last.
    (r) => ({
      ...r,
      prices: [
        ...r.prices,
        { date: "2025-06-05", base: "USD", quote: "UAH", rate: "39" },
        { date: "2025-06-05", base: "USD", quote: "UAH", rate: "38" },
      ],
    }),
    (r) => ({ ...r, prices: [...r.prices.slice(0, -2), ...r.prices.slice(-2).reverse()] }),
    (r) => ({ ...r, currencies: ["UAH"], commodities: ["UAH", "USD", "VOO"] }),
  ];
  let request: RatesRequest = {
    prices: PRICES,
    commodities: ["UAH", "USD", "VOO", "BTC"],
    currencies: ["UAH"],
    from: "2025-06-01",
    to: "2025-06-20",
    previous: null,
  };
  let update = await rates.update(request);
  let cached = update.rows;
  let previous = update.basis;
  for (const [i, step] of steps.entries()) {
    request = step({ ...request, previous: null });
    const full = await rates.update(request);
    update = await rates.update({ ...request, previous });
    cached = apply(cached, update);
    assert.equal(sorted(cached), sorted(full.rows), `step ${i}`);
    previous = update.basis;
  }
});
