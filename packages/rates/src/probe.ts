// The probe journal and the reading of hledger's CSV report (ADR 0036).
//
// The probe holds the price records and one posting of one unit of each commodity,
// to its own account. `hledger bal -D -H --value=end,<CUR>` then prints the value of
// each unit on every day: the daily rate. Transactions never enter valuation, so
// the journal's own postings are left out.
import type { Price, RateRow } from "./contract.ts";

/**
 * Decimal places of the printed rates. CSV prints an amount at its commodity's
 * display precision; without `-c` a rate in UAH would be cut to two places.
 */
export const DIGITS = 18;

const quoted = (symbol: string) => `"${symbol.replaceAll('"', "")}"`;

/** The `P` lines, written once per update and shared by its runs. */
export function priceLines(prices: readonly Price[]): string {
  return prices.map((p) => `P ${p.date} ${quoted(p.base)} ${p.rate} ${quoted(p.quote)}\n`).join("");
}

/**
 * The probe journal. `decimal-mark .` keeps a grouped rate like `88,430.13` from
 * being read as 88.43, which hledger would guess without the journal's own
 * commodity directives.
 */
export function probeJournal(prices: string, commodities: readonly string[], date: string): string {
  const postings = commodities.map((c, i) => `    (probe:c${i})  1 ${quoted(c)}\n`).join("");
  return `decimal-mark .\n\n${prices}\n${date} probe\n${postings}`;
}

/** hledger's arguments for one run: rates in `currency` for every day of [from, endExclusive). */
export function valueArgs(currency: string, from: string, endExclusive: string): string[] {
  return [
    "-f",
    "-",
    "bal",
    "^probe:",
    "-D",
    "-H",
    `--value=end,${currency}`,
    "-b",
    from,
    "-e",
    endExclusive,
    "-N",
    "-O",
    "csv",
    "-c",
    `1.${"0".repeat(DIGITS)} ${quoted(currency)}`,
  ];
}

/** The fields of one CSV line; hledger quotes every field and doubles inner quotes. */
export function csvFields(line: string): string[] {
  const fields: string[] = [];
  const field = /"((?:[^"]|"")*)"(?:,|$)/y;
  let match = field.exec(line);
  while (match) {
    fields.push((match[1] ?? "").replaceAll('""', '"'));
    if (field.lastIndex >= line.length) break;
    match = field.exec(line);
  }
  return fields;
}

const AMOUNT = /^(-?\d+(?:\.\d+)?) ("[^"]*"|\S+)$/;

/**
 * Rows of one run's report. A cell holds the unit's value in `currency`, or the
 * unit itself (`1 GOLD`) on days hledger has no price path for; those are skipped.
 */
export function parseReport(
  csv: string,
  currency: string,
  commodities: readonly string[],
): RateRow[] {
  const lines = csv.split(/\r?\n/).filter((line) => line !== "");
  const dates = csvFields(lines[0] ?? "").slice(1);
  const rows: RateRow[] = [];
  for (const line of lines.slice(1)) {
    const [account = "", ...cells] = csvFields(line);
    const index = /^probe:c(\d+)$/.exec(account)?.[1];
    const commodity = index === undefined ? undefined : commodities[Number(index)];
    if (commodity === undefined) continue;
    cells.forEach((cell, i) => {
      const match = AMOUNT.exec(cell);
      const date = dates[i];
      if (!match || !date || match[2]?.replaceAll('"', "") !== currency) return;
      rows.push({ date, commodity, currency, rate: Number(match[1]) });
    });
  }
  return rows;
}
