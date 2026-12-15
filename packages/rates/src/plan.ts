// Which days and pairs have to be computed again, given what the cached rates were
// computed from (ADR 0036).
//
// hledger values a commodity on day D with the latest price on or before D, so a
// rate on D depends only on the price records dated D or earlier. If no record
// before day C changed, every cached rate before C is still what hledger would
// print, and only C onwards needs a run. Records of the same day are compared in
// order, because hledger uses the last one it read.
import { createHash } from "node:crypto";
import type { Price, RatesBasis, RatesKeep, RatesRequest } from "./contract.ts";

/** One hledger run: `commodities` valued in `currency` from `from` to the request's end. */
export interface Job {
  currency: string;
  commodities: string[];
  from: string;
}

export interface Plan {
  keep: RatesKeep | null;
  jobs: Job[];
  basis: RatesBasis;
}

/** The day after `date`, YYYY-MM-DD. */
export function nextDay(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

/** A short digest of each day's records, so the basis stays small in the cache. */
export function priceDays(prices: readonly Price[]): Record<string, string> {
  const days = new Map<string, string[]>();
  for (const p of prices) {
    const records = days.get(p.date) ?? [];
    records.push(`${p.base}\t${p.rate}\t${p.quote}`);
    days.set(p.date, records);
  }
  const digests: Record<string, string> = {};
  for (const date of [...days.keys()].sort()) {
    const records = days.get(date) ?? [];
    digests[date] = createHash("sha256")
      .update(records.join("\n"))
      .digest("base64url")
      .slice(0, 12);
  }
  return digests;
}

/** The earliest day whose records differ between the two digests, or null. */
export function firstChangedDay(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
): string | null {
  const dates = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  return dates.find((date) => before[date] !== after[date]) ?? null;
}

export function plan(request: RatesRequest): Plan {
  const { from, to, previous } = request;
  const commodities = [...request.commodities];
  const currencies = [...request.currencies];
  const basis: RatesBasis = { from, to, commodities, currencies, days: priceDays(request.prices) };
  const everything: Plan = {
    keep: null,
    jobs: currencies.map((currency) => ({ currency, commodities, from })),
    basis,
  };
  // Rows before a later `from` would have to be dropped and rows before an earlier
  // one added; a change of the first transaction's date is rare, so it starts over.
  if (!previous || previous.from !== from) return everything;

  // The first day to compute: the first changed price, the first day not cached
  // yet, or none at all (the day after `to`) when nothing changed.
  const changed = firstChangedDay(previous.days, basis.days);
  const end = nextDay(to);
  const cutoff = [nextDay(previous.to), end, ...(changed ? [changed] : [])].sort()[0] ?? end;
  if (cutoff <= from) return everything;

  const kept = commodities.filter((c) => previous.commodities.includes(c));
  const added = commodities.filter((c) => !previous.commodities.includes(c));
  const keptCurrencies = currencies.filter((c) => previous.currencies.includes(c));
  const jobs: Job[] = [];
  for (const currency of currencies) {
    if (!keptCurrencies.includes(currency)) {
      jobs.push({ currency, commodities, from });
      continue;
    }
    if (cutoff <= to && kept.length > 0) jobs.push({ currency, commodities: kept, from: cutoff });
    if (added.length > 0) jobs.push({ currency, commodities: added, from });
  }
  const keep =
    kept.length > 0 && keptCurrencies.length > 0
      ? { before: cutoff, commodities: kept, currencies: keptCurrencies }
      : null;
  return { keep, jobs, basis };
}
