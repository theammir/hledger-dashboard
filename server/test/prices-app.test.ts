// Price sources set in the dashboard (ADR 0017), on the test journal with a stub
// pricehist: one row per day at a fixed rate per ticker. "Today" is 2026-01-15;
// the journal's newest prices are from 2025-12-15.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { createStubPrices } from "../src/adapters/stub/prices.ts";
import { readJournalFile, saveJournalFile } from "../src/app/journal.ts";
import {
  MANUAL,
  priceOverview,
  refreshPrices,
  savePriceSource,
  testPriceSource,
} from "../src/app/prices.ts";
import { ConflictError, NotFoundError, ValidationError } from "../src/domain/errors.ts";
import type { Deps } from "../src/ports/deps.ts";
import { createTestDeps } from "./support/deps.ts";

let deps: Deps;
let feed: ReturnType<typeof createStubPrices>;
beforeEach(async () => {
  deps = await createTestDeps();
  feed = deps.prices as ReturnType<typeof createStubPrices>;
});

const usd = { commodity: "USD", source: "yahoo", quote: "UAH", ticker: "USDUAH=X" };

test("every commodity but the main currency is listed, with a suggestion from its prices", async () => {
  const overview = await priceOverview(deps);
  assert.equal(overview.pricesFile, "prices.journal");
  assert.equal(overview.pricesFileIncluded, true);
  assert.deepEqual(
    overview.commodities.map((c) => [c.commodity, c.latest?.date, c.suggestion]),
    [
      ["EUR", "2025-12-15", { source: "yahoo", quote: "UAH", ticker: "EURUAH=X" }],
      ["USD", "2025-12-15", { source: "yahoo", quote: "UAH", ticker: "USDUAH=X" }],
      ["VOO", "2025-12-15", { source: "yahoo", quote: "USD", ticker: "VOO" }],
    ],
  );
});

test("saving a source fetches from the day after its latest price, once", async () => {
  const events: string[] = [];
  deps.events.subscribe((e) => events.push(e.type));
  const saved = await savePriceSource(deps, usd, null);
  assert.equal(saved.config.version, 1);
  assert.deepEqual(
    feed.queries.map((q) => [q.ticker, q.from, q.to]),
    [["USDUAH=X", "2025-12-16", "2026-01-15"]],
  );
  assert.equal(saved.added, 31);
  assert.deepEqual(events, ["rates"]);
  const { rows } = await deps.cache.query(
    "SELECT rate FROM rate WHERE commodity = 'USD' AND currency = 'UAH' AND date = $d",
    { d: "2026-01-15" },
  );
  assert.deepEqual(rows, [{ rate: 41.5 }]);

  const again = await refreshPrices(deps);
  assert.equal(again.added, 0);
  assert.equal(feed.queries.length, 1, "nothing left to fetch today");

  const overview = await priceOverview(deps);
  const row = overview.commodities.find((c) => c.commodity === "USD");
  assert.deepEqual([row?.latest, row?.suggestion], [{ quote: "UAH", date: "2026-01-15" }, null]);
  assert.equal(overview.pending, 31);
});

test("a commodity that is the quote of a source needs no suggestion", async () => {
  await savePriceSource(
    deps,
    { commodity: "VOO", source: "yahoo", quote: "USD", ticker: "VOO" },
    null,
  );
  const overview = await priceOverview(deps);
  const row = overview.commodities.find((c) => c.commodity === "USD");
  assert.deepEqual([row?.quoteOf, row?.suggestion], [["VOO"], null]);
});

test("Test shows the last week without saving; a bad ticker is a validation error", async () => {
  const { rows } = await testPriceSource(deps, usd);
  assert.deepEqual(
    [rows.length, rows[0]?.date, rows.at(-1)],
    [8, "2026-01-08", { date: "2026-01-15", base: "USD", quote: "UAH", rate: "41.50" }],
  );
  assert.deepEqual(await deps.state.listPriceSources(), []);
  await assert.rejects(
    testPriceSource(deps, { ...usd, ticker: "NOPE" }),
    (e: unknown) => e instanceof ValidationError && /NOPE/.test(e.message),
  );
});

test("sources are checked before they are saved", async () => {
  const invalid = [
    { ...usd, source: "nosuch" },
    { ...usd, quote: "USD" },
    { ...usd, quote: "XYZ" },
    { ...usd, ticker: " " },
  ];
  for (const input of invalid) {
    await assert.rejects(
      savePriceSource(deps, input, null),
      ValidationError,
      JSON.stringify(input),
    );
  }
  await assert.rejects(savePriceSource(deps, { ...usd, commodity: "XYZ" }, null), NotFoundError);
  await savePriceSource(deps, usd, null);
  await assert.rejects(savePriceSource(deps, usd, null), ConflictError);
});

test("a manual commodity is never fetched and no longer suggested", async () => {
  const saved = await savePriceSource(
    deps,
    { commodity: "VOO", source: MANUAL, quote: "USD", ticker: "VOO" },
    null,
  );
  assert.deepEqual([saved.config.quote, saved.config.ticker, saved.added], [null, null, 0]);
  await refreshPrices(deps);
  assert.deepEqual(feed.queries, []);
  const row = (await priceOverview(deps)).commodities.find((c) => c.commodity === "VOO");
  assert.equal(row?.suggestion, null);
});

test("one failing source does not stop the others", async () => {
  await deps.state.savePriceSource({ ...usd, ticker: "BROKEN" }, null);
  await deps.state.savePriceSource(
    { commodity: "EUR", source: "yahoo", quote: "UAH", ticker: "EURUAH=X" },
    null,
  );
  const result = await refreshPrices(deps);
  assert.deepEqual(result.failed, [{ commodity: "USD", message: "Invalid pair 'BROKEN'" }]);
  assert.equal(result.added, 31);
});

test("a web save commits the pending prices with the edit, sorted into the prices journal", async () => {
  await savePriceSource(deps, usd, null);
  const file = await readJournalFile(deps, "2025.journal");
  await saveJournalFile(deps, {
    path: "2025.journal",
    content: `${file.content}\n; edited\n`,
    baseRevision: file.revision,
  });
  assert.deepEqual(await deps.state.pendingPrices(), []);
  const prices = await deps.repo.readFile("prices.journal");
  assert.match(
    prices,
    /P 2025-12-15 VOO 430.00 USD\n\nP 2025-12-16 USD 41.50 UAH\n\nP 2025-12-17 USD 41.50 UAH\n/,
  );
  assert.ok(prices.endsWith("P 2026-01-15 USD 41.50 UAH\n"));
  const { rows } = await deps.cache.query(
    "SELECT origin, count(*) AS n FROM price WHERE date > DATE '2025-12-15' GROUP BY origin",
    {},
  );
  assert.deepEqual(rows, [{ origin: "journal", n: 31 }]);
});

test("a prices journal with other lines keeps the prices pending but saves the edit", async () => {
  await savePriceSource(deps, usd, null);
  const prices = await readJournalFile(deps, "prices.journal");
  await saveJournalFile(deps, {
    path: "prices.journal",
    content: `${prices.content}; a note\n`,
    baseRevision: prices.revision,
  });
  assert.match(await deps.repo.readFile("prices.journal"), /; a note\n$/);
  assert.equal((await deps.state.pendingPrices()).length, 31);
});
