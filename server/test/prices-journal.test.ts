import assert from "node:assert/strict";
import { test } from "node:test";
import { ValidationError } from "../src/domain/errors.ts";
import { foreignLine, mergePrices, parsePriceLine } from "../src/domain/prices-journal.ts";

const usd = (date: string, rate: string) => ({ date, base: "USD", quote: "UAH", rate });

test("P lines are parsed in hledger's forms", () => {
  assert.deepEqual(parsePriceLine("P 2024-01-01 USD 39.46 UAH"), {
    date: "2024-01-01",
    base: "USD",
    quote: "UAH",
    rate: "39.46",
  });
  assert.deepEqual(parsePriceLine("P 2024/01/02 00:00:00 VOO $380.08 ; close"), {
    date: "2024-01-02",
    base: "VOO",
    quote: "$",
    rate: "380.08",
  });
  assert.deepEqual(parsePriceLine('P 2024-01-03 "VWCE 2" 1,000.50 "EUR"'), {
    date: "2024-01-03",
    base: "VWCE 2",
    quote: "EUR",
    rate: "1,000.50",
  });
  assert.equal(parsePriceLine("; P 2024-01-01 USD 39.46 UAH"), null);
  assert.equal(parsePriceLine("2024-01-01 Groceries"), null);
});

test("new rows are merged into days: sorted, one blank line between days", () => {
  const text = [
    "; Prices, written by the dashboard.",
    "",
    "",
    "P 2025-01-02 USD 39.50 UAH",
    "P 2025-01-01 USD 39.46 UAH",
    "P 2025-01-01 EUR 42.60 UAH",
    "",
  ].join("\n");
  const { text: merged, added } = mergePrices(text, [
    usd("2025-01-03", "39.70"),
    { date: "2025-01-02", base: "EUR", quote: "UAH", rate: "42.70" },
    usd("2025-01-02", "99"), // already in the file for that day
  ]);
  assert.equal(added.length, 2);
  assert.equal(
    merged,
    [
      "; Prices, written by the dashboard.",
      "",
      "P 2025-01-01 EUR 42.60 UAH",
      "P 2025-01-01 USD 39.46 UAH",
      "",
      "P 2025-01-02 EUR 42.70 UAH",
      "P 2025-01-02 USD 39.50 UAH",
      "",
      "P 2025-01-03 USD 39.70 UAH",
      "",
    ].join("\n"),
  );
});

test("merging is idempotent, and nothing to add leaves the text untouched", () => {
  const messy = "P 2025-01-02 USD 39.50 UAH\nP 2025-01-01 USD 39.46 UAH\n";
  assert.deepEqual(mergePrices(messy, [usd("2025-01-01", "1")]), { text: messy, added: [] });
  const once = mergePrices(messy, [usd("2025-01-03", "39.7")]).text;
  assert.equal(mergePrices(once, [usd("2025-01-03", "39.7")]).text, once);
  assert.equal(
    mergePrices(once, [usd("2025-01-04", "39.8")]).text.startsWith(once.trimEnd()),
    true,
  );
});

test("an empty file gets records without a header", () => {
  assert.equal(
    mergePrices("", [usd("2025-01-01", "41"), usd("2025-01-01", "41")]).text,
    "P 2025-01-01 USD 41 UAH\n",
  );
});

test("symbols that need quotes are quoted", () => {
  const { text } = mergePrices("", [
    { date: "2025-01-01", base: "VWCE 2", quote: "EUR", rate: "1" },
  ]);
  assert.equal(text, 'P 2025-01-01 "VWCE 2" 1 EUR\n');
});

test("a line that is not a P record after the first one stops the merge", () => {
  const text = "P 2025-01-01 USD 39.46 UAH\n; a note the author wrote\nP 2025-01-02 USD 39.5 UAH\n";
  assert.equal(foreignLine(text), 2);
  assert.equal(foreignLine("; header only\n"), null);
  assert.throws(
    () => mergePrices(text, [usd("2025-01-03", "40")], "prices.journal"),
    (error: unknown) =>
      error instanceof ValidationError &&
      error.details?.line === 2 &&
      /prices.journal:2/.test(error.message),
  );
});
