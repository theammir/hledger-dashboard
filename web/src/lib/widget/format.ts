export type FormatName = "money" | "compact" | "percent";

const isMissing = (v: unknown) =>
  v === null || v === undefined || v === "" || Number.isNaN(Number(v));

export function formatters(currency: string): Record<FormatName, (value: unknown) => string> {
  return {
    money: (v) =>
      isMissing(v) ? "—" : `${Math.round(Number(v)).toLocaleString("en-US")} ${currency}`,
    compact: (v) =>
      isMissing(v)
        ? "—"
        : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(
            Number(v),
          ),
    percent: (v) => (isMissing(v) ? "—" : `${(Number(v) * 100).toFixed(1)}%`),
  };
}
