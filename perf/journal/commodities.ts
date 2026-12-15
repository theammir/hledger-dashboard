// The commodities of the large journal (tasks/task5/spec.md): real tickers, so the
// prices are real market data and the valuation work matches a real portfolio.
// `ticker` is the Yahoo symbol pricehist fetches; `quote` is the currency the price
// is in. UAH is the main currency and has no price of its own.

export type Kind = "currency" | "asset";
export type Group = "fiat" | "stock" | "etf" | "crypto";

export interface Commodity {
  symbol: string;
  kind: Kind;
  group: Group;
  ticker: string | null;
  quote: string | null;
  /** Units are written with this many decimals. */
  precision: number;
}

const fiat = (symbol: string, ticker: string, quote: string): Commodity => ({
  symbol,
  kind: "currency",
  group: "fiat",
  ticker,
  quote,
  precision: 2,
});
const asset = (
  symbol: string,
  group: Exclude<Group, "fiat">,
  ticker = symbol,
  quote = "USD",
): Commodity => ({
  symbol,
  kind: "asset",
  group,
  ticker,
  quote,
  precision: group === "crypto" ? 6 : 3,
});

export const COMMODITIES: readonly Commodity[] = [
  { symbol: "UAH", kind: "currency", group: "fiat", ticker: null, quote: null, precision: 2 },
  fiat("USD", "USDUAH=X", "UAH"),
  fiat("EUR", "EURUSD=X", "USD"),
  fiat("GBP", "GBPUSD=X", "USD"),
  fiat("PLN", "PLNUSD=X", "USD"),
  asset("AAPL", "stock"),
  asset("MSFT", "stock"),
  asset("GOOGL", "stock"),
  asset("AMZN", "stock"),
  asset("NVDA", "stock"),
  asset("TSLA", "stock"),
  asset("META", "stock"),
  asset("JPM", "stock"),
  asset("KO", "stock"),
  asset("VOO", "etf"),
  asset("VTI", "etf"),
  asset("QQQ", "etf"),
  asset("VXUS", "etf"),
  asset("BND", "etf"),
  asset("GLD", "etf"),
  asset("SCHD", "etf"),
  asset("VWCE", "etf", "VWCE.DE", "EUR"),
  asset("IWDA", "etf", "IWDA.AS", "EUR"),
  asset("BTC", "crypto", "BTC-USD"),
  asset("ETH", "crypto", "ETH-USD"),
  asset("SOL", "crypto", "SOL-USD"),
  asset("ADA", "crypto", "ADA-USD"),
  asset("DOGE", "crypto", "DOGE-USD"),
  asset("XRP", "crypto", "XRP-USD"),
];

/** The ten years the journal covers. Fixed, so a cached price file stays valid. */
export const FIRST_DAY = "2016-01-01";
export const LAST_DAY = "2025-12-31";
