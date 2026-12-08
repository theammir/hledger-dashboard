import type { PriceRow } from "./ledger.ts";
export interface PriceSource {
  fetch(request: {
    pairs: ReadonlyArray<{ base: string; quote: string }>;
    date: string;
  }): Promise<PriceRow[]>;
}
