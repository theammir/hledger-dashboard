import assert from "node:assert/strict";
import { test } from "node:test";
import type { Price, RatesBasis, RatesRequest } from "../src/contract.ts";
import { firstChangedDay, nextDay, plan, priceDays } from "../src/plan.ts";

const prices: Price[] = [
  { date: "2025-01-01", base: "USD", quote: "UAH", rate: "41" },
  { date: "2025-01-01", base: "EUR", quote: "UAH", rate: "43" },
  { date: "2025-01-10", base: "USD", quote: "UAH", rate: "42" },
];

const request = (over: Partial<RatesRequest> = {}): RatesRequest => ({
  prices,
  commodities: ["UAH", "USD", "EUR"],
  currencies: ["UAH", "USD"],
  from: "2025-01-01",
  to: "2025-01-31",
  previous: null,
  ...over,
});

/** The basis a run of `request()` would have stored. */
const previous = (over: Partial<RatesBasis> = {}): RatesBasis => ({
  ...plan(request()).basis,
  ...over,
});

test("nextDay crosses months and leap days", () => {
  assert.equal(nextDay("2025-01-31"), "2025-02-01");
  assert.equal(nextDay("2024-02-28"), "2024-02-29");
  assert.equal(nextDay("2025-12-31"), "2026-01-01");
});

test("priceDays: one digest per day, sensitive to the order within the day", () => {
  const days = priceDays(prices);
  assert.deepEqual(Object.keys(days), ["2025-01-01", "2025-01-10"]);
  const swapped = priceDays([prices[1], prices[0], prices[2]] as Price[]);
  assert.notEqual(swapped["2025-01-01"], days["2025-01-01"]);
  assert.equal(swapped["2025-01-10"], days["2025-01-10"]);
});

test("firstChangedDay finds edits, additions and removals", () => {
  assert.equal(firstChangedDay({ a: "1", b: "2" }, { a: "1", b: "2" }), null);
  assert.equal(firstChangedDay({ a: "1", c: "2" }, { a: "1", b: "9", c: "2" }), "b");
  assert.equal(firstChangedDay({ a: "1", b: "2" }, { a: "1" }), "b");
  assert.equal(firstChangedDay({ a: "1" }, { a: "2" }), "a");
});

test("without a previous basis every currency is computed from the first day", () => {
  const { keep, jobs } = plan(request());
  assert.equal(keep, null);
  assert.deepEqual(jobs, [
    { currency: "UAH", commodities: ["UAH", "USD", "EUR"], from: "2025-01-01" },
    { currency: "USD", commodities: ["UAH", "USD", "EUR"], from: "2025-01-01" },
  ]);
});

test("a new day computes only that day and keeps the rest", () => {
  const { keep, jobs } = plan(request({ to: "2025-02-01", previous: previous() }));
  assert.deepEqual(keep, {
    before: "2025-02-01",
    commodities: ["UAH", "USD", "EUR"],
    currencies: ["UAH", "USD"],
  });
  assert.deepEqual(
    jobs.map((j) => [j.currency, j.from]),
    [
      ["UAH", "2025-02-01"],
      ["USD", "2025-02-01"],
    ],
  );
});

test("nothing changed: no runs, everything kept", () => {
  const { keep, jobs } = plan(request({ previous: previous() }));
  assert.deepEqual(jobs, []);
  assert.equal(keep?.before, "2025-02-01");
});

test("a changed price recomputes from its day", () => {
  const edited = prices.map((p) => (p.date === "2025-01-10" ? { ...p, rate: "42.5" } : p));
  const { keep, jobs } = plan(request({ prices: edited, previous: previous() }));
  assert.equal(keep?.before, "2025-01-10");
  assert.deepEqual(new Set(jobs.map((j) => j.from)), new Set(["2025-01-10"]));
});

test("a price added before the first day recomputes everything", () => {
  const earlier = [{ date: "2024-12-01", base: "USD", quote: "UAH", rate: "40" }, ...prices];
  const { keep, jobs } = plan(request({ prices: earlier, previous: previous() }));
  assert.equal(keep, null);
  assert.ok(jobs.every((j) => j.from === "2025-01-01"));
});

test("a new commodity and a new currency are computed from the first day", () => {
  const { keep, jobs } = plan(
    request({
      commodities: ["UAH", "USD", "EUR", "VOO"],
      currencies: ["UAH", "USD", "EUR"],
      to: "2025-02-01",
      previous: previous(),
    }),
  );
  assert.deepEqual(keep, {
    before: "2025-02-01",
    commodities: ["UAH", "USD", "EUR"],
    currencies: ["UAH", "USD"],
  });
  assert.deepEqual(jobs, [
    { currency: "UAH", commodities: ["UAH", "USD", "EUR"], from: "2025-02-01" },
    { currency: "UAH", commodities: ["VOO"], from: "2025-01-01" },
    { currency: "USD", commodities: ["UAH", "USD", "EUR"], from: "2025-02-01" },
    { currency: "USD", commodities: ["VOO"], from: "2025-01-01" },
    { currency: "EUR", commodities: ["UAH", "USD", "EUR", "VOO"], from: "2025-01-01" },
  ]);
});

test("a removed commodity or currency is not kept", () => {
  const { keep } = plan(
    request({ commodities: ["UAH", "USD"], currencies: ["UAH"], previous: previous() }),
  );
  assert.deepEqual(keep, {
    before: "2025-02-01",
    commodities: ["UAH", "USD"],
    currencies: ["UAH"],
  });
});

test("an earlier end keeps only the days up to it", () => {
  const { keep, jobs } = plan(request({ to: "2025-01-20", previous: previous() }));
  assert.equal(keep?.before, "2025-01-21");
  assert.deepEqual(jobs, []);
});

test("a changed first day starts over", () => {
  const { keep } = plan(request({ previous: previous({ from: "2024-06-01" }) }));
  assert.equal(keep, null);
});
