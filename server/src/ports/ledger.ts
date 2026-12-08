// What the app needs from hledger. Shapes follow hledger 1.52 JSON output.
export type TxnStatus = "unmarked" | "pending" | "cleared";
export type CommodityKind = "currency" | "asset";
export interface Tag {
  name: string;
  value: string;
}
export interface LedgerPosting {
  account: string;
  date: string;
  status: TxnStatus;
  commodity: string;
  amount: string;
  costCommodity: string | null;
  costAmount: string | null;
  tags: Tag[];
}
export interface LedgerTxn {
  id: number;
  date: string;
  date2: string | null;
  status: TxnStatus;
  code: string;
  description: string;
  comment: string;
  sourceFile: string;
  sourceLine: number;
  postings: LedgerPosting[];
}
export interface LedgerAccount {
  name: string;
  type: string | null;
}
export interface CommodityRow {
  symbol: string;
  kind: CommodityKind;
  /** Display decimal places, from the commodity directive or the journal (domain.md). */
  precision: number;
}
export interface LedgerSnapshot {
  txns: LedgerTxn[];
  accounts: LedgerAccount[];
  commodities: CommodityRow[];
}
export interface PriceRow {
  date: string;
  base: string;
  quote: string;
  rate: string;
}
export interface RateRow {
  date: string;
  commodity: string;
  currency: string;
  rate: number;
}
export interface RateRequest {
  commodities: readonly string[];
  currencies: readonly string[];
  from: string;
  to: string;
  extraPrices: readonly PriceRow[];
}
export interface Ledger {
  version(): Promise<string>;
  /** Throws ValidationError with hledger's message; file paths relative to the journal's directory. */
  check(mainFile: string): Promise<void>;
  /** Absolute paths of the main file and everything it includes. */
  files(mainFile: string): Promise<string[]>;
  snapshot(mainFile: string): Promise<LedgerSnapshot>;
  /** The `P` records of the journal and its includes, rates as written. */
  prices(mainFile: string): Promise<PriceRow[]>;
  /** One row per day and (commodity, currency) where hledger can value the commodity. */
  rates(mainFile: string, request: RateRequest): Promise<RateRow[]>;
}
