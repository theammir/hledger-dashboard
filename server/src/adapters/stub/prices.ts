// Stage A stand-in for pricehist (ADR 0008): returns fixed rates for known pairs.
import type { PriceSource } from "../../ports/prices.ts";

export function createStubPrices(table: Readonly<Record<string, string>>): PriceSource {
  return {
    fetch: async ({ pairs, date }) =>
      pairs.flatMap(({ base, quote }) => {
        const rate = table[`${base}/${quote}`];
        return rate === undefined ? [] : [{ date, base, quote, rate }];
      }),
  };
}
