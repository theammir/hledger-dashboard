import type { PriceRow } from "./ledger.ts";

export interface PriceQuery {
  /** A pricehist source, e.g. `yahoo` or `ecb`. */
  source: string;
  /** The source's name for the pair: `USDUAH=X` or `VOO` on Yahoo, `EUR/USD` on the ECB. */
  ticker: string;
  /** Names the rows get, whatever the source calls them. */
  base: string;
  quote: string;
  /** Inclusive dates. */
  from: string;
  to: string;
}

export type PriceFetch =
  | { ok: true; rows: PriceRow[] }
  /** The source refused or failed; `message` is meant for the author. */
  | { ok: false; message: string };

/** Daily prices from outside (ADR 0008, ADR 0017). */
export interface PriceFeed {
  sources(): Promise<string[]>;
  /** No data for the range (a weekend, a holiday) is `ok` with no rows. */
  fetch(query: PriceQuery): Promise<PriceFetch>;
}
