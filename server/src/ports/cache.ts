import type { AccountRow } from "../domain/accounts.ts";
import type { CommodityRow, LedgerTxn, PriceRow, RateRow } from "./ledger.ts";
export type QueryParams = Readonly<Record<string, string | number>>;
/**
 * What a cache was built from: the journal revision, and a digest of every other
 * input (the day the rates run to, the pending prices, the account roles).
 * Ingest skips a rebuild only when both match.
 */
export interface CacheKey {
  revision: string;
  inputs: string;
}
export interface CacheSnapshot {
  key: CacheKey;
  ingestedAt: string;
  txns: LedgerTxn[];
  accounts: AccountRow[];
  commodities: CommodityRow[];
  /** `P` records: from the journal, and pending ones not yet committed (ADR 0008). */
  prices: Array<PriceRow & { origin: "journal" | "pending" }>;
  rates: RateRow[];
}
export interface CommodityUsage {
  commodity: string;
  /** Date of its first posting. */
  firstDate: string;
  /** The cost commodity it is most often bought with, if any. */
  boughtWith: string | null;
}
export interface QueryResult {
  columns: string[];
  rows: Array<Record<string, unknown>>;
}
export interface Cache {
  revision(): Promise<string | null>;
  key(): Promise<CacheKey | null>;
  /** Replaces the whole cache in one transaction; readers never see a half-built cache. */
  replace(snapshot: CacheSnapshot): Promise<void>;
  commodities(): Promise<CommodityRow[]>;
  /** The latest price date of every (base, quote) pair, journal and pending. */
  latestPrices(): Promise<Array<{ base: string; quote: string; date: string }>>;
  commodityUsage(): Promise<CommodityUsage[]>;
  /** First and last transaction date, for the dashboard's "all" range; null when empty. */
  span(): Promise<{ from: string; to: string } | null>;
  /** Runs one read-only SELECT against the w1 views. Throws QueryFailedError. */
  query(
    sql: string,
    params: QueryParams,
    options?: { timeoutMs?: number | undefined },
  ): Promise<QueryResult>;
  /**
   * Runs a single SELECT with sample parameters and returns its column names.
   * It runs in full, not with LIMIT 0: DuckDB skips executing a LIMIT 0 query, so
   * errors that only appear while rows are computed (a bad cast) would pass.
   * Throws QueryFailedError.
   */
  validate(sql: string, params: QueryParams): Promise<string[]>;
  /**
   * Like `validate`, but a query that does not run is reported, not thrown, and
   * the rows come back too: for callers that pass the result on, such as the
   * assistant telling the model.
   */
  describe(sql: string, params: QueryParams): Promise<QueryResult | { error: string }>;
}
