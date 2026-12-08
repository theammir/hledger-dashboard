// Tests' stand-in for pricehist: a fixed rate per ticker, one row per day.
import { addDays } from "../../domain/period.ts";
import type { PriceFeed, PriceQuery } from "../../ports/prices.ts";

export function createStubPrices(table: Readonly<Record<string, string>>): PriceFeed & {
  queries: PriceQuery[];
} {
  const queries: PriceQuery[] = [];
  return {
    queries,
    sources: async () => ["ecb", "yahoo"],
    fetch: async (query) => {
      queries.push(query);
      const rate = table[query.ticker];
      if (rate === undefined) return { ok: false, message: `Invalid pair '${query.ticker}'` };
      const rows = [];
      for (let date = query.from; date <= query.to; date = addDays(date, 1)) {
        rows.push({ date, base: query.base, quote: query.quote, rate });
      }
      return { ok: true, rows };
    },
  };
}
