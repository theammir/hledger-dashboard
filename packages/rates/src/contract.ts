// The public contract of the rates library (ADR 0035). Everything the library needs
// from outside comes in through `RatesDeps` or the request; it imports no part of
// the app and starts no process of its own.

/** A `P` record: one `base` costs `rate` of `quote` from `date` on. */
export interface Price {
  date: string;
  base: string;
  quote: string;
  /** The number as written in the journal, with `.` as the decimal mark. */
  rate: string;
}

/** The value of one unit of `commodity` in `currency` on `date`, as hledger computes it. */
export interface RateRow {
  date: string;
  commodity: string;
  currency: string;
  rate: number;
}

/**
 * What a set of cached rates was computed from. The caller stores it next to the
 * rates and hands it back with the next request, so that only the days whose
 * prices changed are computed again (ADR 0036).
 */
export interface RatesBasis {
  from: string;
  to: string;
  commodities: string[];
  currencies: string[];
  /** A short digest of each day's price records, in the order hledger reads them. */
  days: Record<string, string>;
}

export interface RatesRequest {
  /** Every `P` record hledger should know, in the order it should read them. */
  prices: readonly Price[];
  commodities: readonly string[];
  currencies: readonly string[];
  /** The first and the last day to compute, YYYY-MM-DD, both included. */
  from: string;
  to: string;
  /** The basis of the rates the caller has cached, or null to compute every day. */
  previous: RatesBasis | null;
}

/** The cached rows that stay valid: days before `before`, for these pairs only. */
export interface RatesKeep {
  before: string;
  commodities: string[];
  currencies: string[];
}

export interface RatesUpdate {
  /** Null when no cached row can be kept. */
  keep: RatesKeep | null;
  /** The rows to add to the kept ones; none of them falls inside `keep`. */
  rows: RateRow[];
  /** To store with the rates and pass back as `previous` next time. */
  basis: RatesBasis;
}

/**
 * Runs hledger with `args` and the journal `input` on its standard input
 * (`-f -`), and resolves to its standard output. A non-zero exit rejects.
 */
export type RunHledger = (args: readonly string[], input: string) => Promise<string>;

export interface RatesDeps {
  hledger: RunHledger;
  /** How many hledger runs may go at once; each takes one CPU. */
  concurrency: number;
}

export interface Rates {
  update(request: RatesRequest): Promise<RatesUpdate>;
}
