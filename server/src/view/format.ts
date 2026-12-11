export type { FormatName } from "../domain/templates.ts";

import type { FormatName } from "../domain/templates.ts";

const isMissing = (v: unknown) =>
  v === null || v === undefined || v === "" || Number.isNaN(Number(v));

/**
 * The number to format. Axis and tooltip formatters get the number itself, but a
 * series `label.formatter` gets ECharts' callback params, whose `value` is the
 * whole dataset row. For those, the number is the first encoded dimension that
 * holds one: `value` for a pie, `x` for a horizontal bar, `y` for a vertical one.
 * A pie's params carry no `dimensionNames`, so an object row's dimension is found
 * by the row's own key order, which is how ECharts numbered the dimensions.
 */
// FEEDBACK(task2): a pie label set to "$fmt:money" showed "—" because the pie's
// params have an empty dimensionNames. See tasks/task2/ai/24-feedback-pie-label-money.md
export function encodedNumber(v: unknown): unknown {
  if (!v || typeof v !== "object" || !("encode" in v) || !("value" in v)) return v;
  const { value, encode, dimensionNames } = v as {
    value: unknown;
    encode: Record<string, number[] | undefined>;
    dimensionNames?: string[];
  };
  if (!value || typeof value !== "object") return value;
  for (const key of ["value", "x", "y"]) {
    const dim = encode[key]?.[0];
    if (dim === undefined) continue;
    const cell = Array.isArray(value)
      ? value[dim]
      : (value as Record<string, unknown>)[dimensionNames?.[dim] ?? Object.keys(value)[dim] ?? ""];
    if (typeof cell === "number") return cell;
  }
  return undefined;
}

// signDisplay "negative": an amount that rounds to zero shows "0", not "-0". Intl also
// rounds halves away from zero, so -2.5 and 2.5 show as -3 and 3 (Math.round gave -2).
const wholeNumber = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
  signDisplay: "negative",
});
const compactNumber = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
  signDisplay: "negative",
});
const percentage = new Intl.NumberFormat("en-US", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: "negative",
});

export function formatters(currency: string): Record<FormatName, (value: unknown) => string> {
  const formats: Record<FormatName, (v: unknown) => string> = {
    money: (v) => (isMissing(v) ? "—" : `${wholeNumber.format(Number(v))} ${currency}`),
    compact: (v) => (isMissing(v) ? "—" : compactNumber.format(Number(v))),
    percent: (v) => (isMissing(v) ? "—" : percentage.format(Number(v))),
  };
  return {
    money: (v) => formats.money(encodedNumber(v)),
    compact: (v) => formats.compact(encodedNumber(v)),
    percent: (v) => formats.percent(encodedNumber(v)),
  };
}
