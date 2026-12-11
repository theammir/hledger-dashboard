// The prices journal is written by this service (ADR 0008, ADR 0017): new `P`
// records are merged in, and the file is kept in one shape so diffs stay small
// and readable:
//
//   <lines before the first P record, as they were>
//
//   P 2025-01-01 EUR 42.60 UAH
//   P 2025-01-01 USD 39.46 UAH
//
//   P 2025-01-02 USD 39.50 UAH
//
// Days are in date order, separated by one blank line; records within a day are
// sorted by commodity, then by the quote. Anything else after the first record
// stops the merge, so nothing the author wrote there is dropped silently.
import { ValidationError } from "./errors.ts";

/** Where pending prices go until the author picks another file in the dashboard. */
export const DEFAULT_PRICES_FILE = "prices.journal";

export interface PriceRecord {
  date: string;
  base: string;
  quote: string;
  rate: string;
}

const P_LINE =
  /^P[ \t]+(\d{4})[-/.](\d{2})[-/.](\d{2})(?:[ \t]+\d{1,2}:\d{2}(?::\d{2})?)?[ \t]+("[^"]+"|[^\s"]+)[ \t]+([^;]+?)[ \t]*(?:;.*)?$/;
const NUMBER = /[-+]?\d[\d.,]*/;

const unquote = (symbol: string) => symbol.replace(/^"(.*)"$/, "$1");

/** Commodity symbols with digits, spaces or punctuation must be quoted in a journal. */
const symbol = (s: string) => (/[\s\d"\-+.,;:@=*/^&|<>{}[\]()~!?]/.test(s) ? `"${s}"` : s);

export function formatPriceRecord(row: PriceRecord): string {
  return `P ${row.date} ${symbol(row.base)} ${row.rate} ${symbol(row.quote)}`;
}

/** Date, commodity, rate text and quote of a `P` directive, or null for any other line. */
export function parsePriceLine(line: string): PriceRecord | null {
  const match = P_LINE.exec(line);
  if (!match) return null;
  const [, y, m, d, base = "", amount = ""] = match;
  const rate = NUMBER.exec(amount)?.[0];
  const quote = unquote(amount.replace(NUMBER, "").trim());
  if (!quote || !rate) return null;
  return { date: `${y}-${m}-${d}`, base: unquote(base), quote, rate };
}

/**
 * The 1-based number of the first line after the first `P` record that is neither
 * a `P` record nor blank, or null if the file can be merged into.
 */
export function foreignLine(text: string): number | null {
  const lines = text.split("\n");
  const first = lines.findIndex((line) => parsePriceLine(line) !== null);
  if (first === -1) return null;
  const offset = lines
    .slice(first)
    .findIndex((line) => line.trim() !== "" && parsePriceLine(line) === null);
  return offset === -1 ? null : first + offset + 1;
}

const key = (r: { date: string; base: string; quote: string }) => `${r.date}|${r.base}|${r.quote}`;

/**
 * Adds the rows that the file does not already have for the same day and pair,
 * and returns the file in the shape above. When nothing is added the text is
 * returned unchanged, so a no-op never becomes a reformatting commit.
 */
export function mergePrices(
  text: string,
  rows: readonly PriceRecord[],
  file = "prices journal",
): { text: string; added: PriceRecord[] } {
  const lines = text.split("\n");
  const foreign = foreignLine(text);
  if (foreign !== null) {
    throw new ValidationError(
      `${file}:${foreign} is not a P record; only P records and blank lines may follow the first one`,
      [],
      { file, line: foreign },
    );
  }
  const first = lines.findIndex((line) => parsePriceLine(line) !== null);
  const header = first === -1 ? lines : lines.slice(0, first);
  const records: Array<{ date: string; base: string; quote: string; line: string }> = [];
  for (const line of first === -1 ? [] : lines.slice(first)) {
    const parsed = parsePriceLine(line);
    if (parsed) records.push({ ...parsed, line: line.trimEnd() });
  }

  const known = new Set(records.map(key));
  const added: PriceRecord[] = [];
  for (const row of rows) {
    if (known.has(key(row))) continue;
    known.add(key(row));
    added.push(row);
    records.push({ ...row, line: formatPriceRecord(row) });
  }
  if (added.length === 0) return { text, added };

  const days = new Map<string, typeof records>();
  for (const record of records) {
    const day = days.get(record.date) ?? [];
    day.push(record);
    days.set(record.date, day);
  }
  const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const blocks = [...days.keys()].sort(byText).map((date) =>
    (days.get(date) ?? [])
      .sort((a, b) => byText(a.base, b.base) || byText(a.quote, b.quote))
      .map((r) => r.line)
      .join("\n"),
  );
  while (header.length > 0 && (header.at(-1) ?? "").trim() === "") header.pop();
  const head = header.length > 0 ? `${header.join("\n")}\n\n` : "";
  return { text: `${head}${blocks.join("\n\n")}\n`, added };
}
