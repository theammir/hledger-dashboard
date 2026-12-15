import type { AccountRow } from "../domain/accounts.ts";
import type { CommodityRow, LedgerTxn, PriceRow } from "./ledger.ts";
import type { RateRow, RatesBasis, RatesKeep } from "./rates.ts";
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
  /**
   * The daily rates (ADR 0036): the cached rows `keep` names stay, `rows` are added,
   * and `basis` is stored for the next ingest. A null basis keeps nothing next time.
   */
  rates: { keep: RatesKeep | null; rows: RateRow[]; basis: RatesBasis | null };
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
  /** What the cached rates were computed from; null when there are none. */
  rateBasis(): Promise<RatesBasis | null>;
  /** Every (commodity, currency) pair with at least one daily rate. */
  valuedPairs(): Promise<Array<{ commodity: string; currency: string }>>;
  commodities(): Promise<CommodityRow[]>;
  /** The latest price date of every (base, quote) pair, journal and pending. */
  latestPrices(): Promise<Array<{ base: string; quote: string; date: string }>>;
  commodityUsage(): Promise<CommodityUsage[]>;
  /** First and last transaction date, for the dashboard's "all" range; null when empty. */
  span(): Promise<{ from: string; to: string } | null>;
  /** The views widget SQL can read, with their columns in order, for the assistant. */
  columns(): Promise<Array<{ table: string; columns: Array<{ name: string; type: string }> }>>;
  /** Every account name in the journal, sorted. */
  accounts(): Promise<string[]>;
  /** Runs one read-only SELECT against the w1 views. Throws QueryFailedError. */
  query(
    sql: string,
    params: QueryParams,
    options?: { timeoutMs?: number | undefined },
  ): Promise<QueryResult>;
  /**
   * Runs a single SELECT with sample parameters, reporting a query that does not run
   * instead of throwing: for callers that pass the result on, such as the assistant
   * telling the model. It runs in full, never with LIMIT 0: DuckDB answers LIMIT 0
   * without computing rows, so errors raised while computing them (a bad cast) would
   * pass.
   */
  describe(sql: string, params: QueryParams): Promise<QueryResult | { error: string }>;
}
