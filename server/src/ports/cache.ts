import type { AccountRow } from "../domain/accounts.ts";
import type { CommodityRow, LedgerTxn, RateRow } from "./ledger.ts";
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
  rates: RateRow[];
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
  /** First and last transaction date, for the dashboard's "all" range; null when empty. */
  span(): Promise<{ from: string; to: string } | null>;
  /** Runs one read-only SELECT against the w1 views. Throws QueryFailedError. */
  query(
    sql: string,
    params: QueryParams,
    options?: { timeoutMs?: number | undefined },
  ): Promise<QueryResult>;
  /** Single SELECT that runs with LIMIT 0; returns its column names. Throws QueryFailedError. */
  validate(sql: string, params: QueryParams): Promise<string[]>;
}
