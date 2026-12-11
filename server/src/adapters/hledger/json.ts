export interface HQuantity {
  decimalMantissa: bigint; // parsed exactly, see parseHledgerJson
  decimalPlaces: number;
  floatingPoint: number;
}
export interface HAmount {
  acommodity: string;
  aquantity: HQuantity;
  acost: null | { tag: "UnitCost" | "TotalCost"; contents: HAmount };
  /** Display style; in reports it is the commodity's style, in `print` the amount's own. */
  astyle: { asprecision: number | { tag: string } };
}
export interface HPosting {
  paccount: string;
  pamount: HAmount[];
  pdate: string | null;
  pstatus: "Unmarked" | "Pending" | "Cleared";
  ptags: Array<[string, string]>;
}
export interface HTransaction {
  tindex: number;
  tdate: string;
  tdate2: string | null;
  tstatus: "Unmarked" | "Pending" | "Cleared";
  tcode: string;
  tdescription: string;
  tcomment: string;
  tsourcepos: Array<{ sourceName: string; sourceLine: number }>;
  tpostings: HPosting[];
}
export interface HPeriodicReport {
  prDates: Array<[{ contents: string }, { contents: string }]>;
  prRows: Array<{ prrName: string; prrAmounts: HAmount[][] }>;
}

/** JSON.parse that keeps decimalMantissa exact (it can exceed 2^53). */
export function parseHledgerJson<T>(text: string): T {
  return JSON.parse(text, (key, value, context?: { source?: string }) =>
    key === "decimalMantissa" && context?.source !== undefined ? BigInt(context.source) : value,
  ) as T;
}

/** `bal -O json` without a period: rows, then the totals (one amount per commodity). */
export type HBalanceReport = [unknown[], HAmount[]];
