import assert from "node:assert/strict";
import { test } from "node:test";
import { ValidationError } from "../src/domain/errors.ts";
import {
  foreignLine,
  formatPriceRecord,
  mergePrices,
  type PriceRecord,
  parsePriceLine,
} from "../src/domain/prices-journal.ts";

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

// The tests below were added after mutation testing (task 3) showed what the ones
// above let through; see tasks/task3/mutation.md.

test("P lines aligned with several spaces or tabs, and times without seconds, are parsed", () => {
  assert.deepEqual(parsePriceLine("P  2024-01-01 \t10:30   USD \t 39.46  UAH"), {
    date: "2024-01-01",
    base: "USD",
    quote: "UAH",
    rate: "39.46",
  });
});

test("a P line without a rate or without a quote commodity is not a price", () => {
  assert.equal(parsePriceLine("P 2024-01-01 USD UAH"), null);
  assert.equal(parsePriceLine("P 2024-01-01 USD 39.46"), null);
});

test("a file with a header and no P record, without a final newline, can be merged into", () => {
  assert.equal(foreignLine("; prices"), null);
  assert.equal(
    mergePrices("; prices\n; kept as written", [usd("2025-01-01", "41")]).text,
    "; prices\n; kept as written\n\nP 2025-01-01 USD 41 UAH\n",
  );
});

test("blank lines between P records may hold spaces, and trailing spaces are dropped", () => {
  const text = "P 2025-01-01 USD 39.46 UAH   \n   \nP 2025-01-02 USD 39.5 UAH\n";
  assert.equal(foreignLine(text), null);
  assert.equal(
    mergePrices(text, [usd("2025-01-03", "40")]).text,
    "P 2025-01-01 USD 39.46 UAH\n\nP 2025-01-02 USD 39.5 UAH\n\nP 2025-01-03 USD 40 UAH\n",
  );
});

test("a header's trailing lines of spaces are dropped like empty ones", () => {
  assert.equal(
    mergePrices("; prices\n   \n\t\n", [usd("2025-01-01", "41")]).text,
    "; prices\n\nP 2025-01-01 USD 41 UAH\n",
  );
});

// The rules below are checked over many records and orders, not over the one input
// each was found with: a test that pins one order lets through a sort that only
// works for that order.

/** Symbols hledger accepts, plain and quoted; `;` cannot be in a symbol at all. */
const SYMBOLS = [
  "USD",
  "$",
  "€",
  "UAH",
  "VWCE 2",
  "BRK.B",
  "S&P500",
  "A-B",
  "x y z",
  "Ab=c",
  "a(b)",
  "USD2",
];
const RATES = ["39.46", "1,000.50", "-1", "0.0001", "+2", "100"];

test("every record the dashboard writes is read back as the same record", () => {
  for (const base of SYMBOLS) {
    for (const quote of SYMBOLS) {
      for (const rate of RATES) {
        const record = { date: "2025-01-01", base, quote, rate };
        assert.deepEqual(
          parsePriceLine(formatPriceRecord(record)),
          record,
          formatPriceRecord(record),
        );
      }
    }
  }
});

/** A fixed-seed shuffle, so a failing order repeats. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed;
  for (let i = out.length - 1; i > 0; i--) {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

const ROWS: PriceRecord[] = ["2025-01-03", "2025-01-01", "2025-01-02"].flatMap((date) =>
  ["USD", "EUR", "AAPL", "VWCE 2"].flatMap((base) =>
    ["UAH", "EUR", "PLN"]
      .filter((quote) => quote !== base)
      .map((quote) => ({
        date,
        base,
        quote,
        rate: `${date.slice(-1)}.${base.length}${quote.length}`,
      })),
  ),
);

test("the merged file does not depend on the order of the new records", () => {
  const expected = mergePrices("", ROWS).text;
  for (let seed = 1; seed <= 30; seed++) {
    assert.equal(mergePrices("", shuffled(ROWS, seed)).text, expected, `seed ${seed}`);
  }
});

test("records are sorted by day, commodity and quote, with one blank line between days", () => {
  const lines = mergePrices("", shuffled(ROWS, 7)).text.trimEnd().split("\n");
  const records = lines.map(parsePriceLine);
  const sortKey = (r: PriceRecord) => [r.date, r.base, r.quote];
  let previous: PriceRecord | null = null;
  for (const [i, record] of records.entries()) {
    if (record === null) {
      assert.equal(lines[i], "", `line ${i + 1}`);
      const [before, after] = [records[i - 1], records[i + 1]];
      assert.ok(
        before && after && before.date !== after.date,
        `blank line ${i + 1} is between days`,
      );
      continue;
    }
    if (previous) {
      const [a, b] = [sortKey(previous), sortKey(record)];
      const order = a.findIndex((part, k) => part !== b[k]);
      assert.ok(
        order >= 0 && (a[order] as string) < (b[order] as string),
        `line ${i + 1} is in order`,
      );
      if (previous.date !== record.date)
        assert.equal(lines[i - 1], "", `a blank line before ${record.date}`);
    }
    previous = record;
  }
  assert.equal(records.filter(Boolean).length, ROWS.length);
});

test("merging in several steps gives the same file as merging once", () => {
  const once = mergePrices("; prices\n", ROWS).text;
  for (let seed = 1; seed <= 10; seed++) {
    const rows = shuffled(ROWS, seed);
    const cut = seed % rows.length;
    const first = mergePrices("; prices\n", rows.slice(0, cut)).text;
    assert.equal(mergePrices(first, rows.slice(cut)).text, once, `seed ${seed}`);
  }
});
