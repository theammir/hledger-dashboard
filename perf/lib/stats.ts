// Small statistics for the reports: percentiles of samples, and the spread of a
// number over repeated runs.

/** The p-th percentile (0–100) by linear interpolation; NaN for no samples. */
export function percentile(samples: readonly number[], p: number): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return (sorted[lo] ?? 0) + ((sorted[hi] ?? 0) - (sorted[lo] ?? 0)) * (at - lo);
}

export interface Spread {
  median: number;
  min: number;
  max: number;
  /** Coefficient of variation: standard deviation over mean, in percent. */
  cv: number;
  runs: number;
}

export function spread(values: readonly number[]): Spread {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  return {
    median: percentile(values, 50),
    min: Math.min(...values),
    max: Math.max(...values),
    cv: mean === 0 ? 0 : (Math.sqrt(variance) / mean) * 100,
    runs: values.length,
  };
}

export const ms = (n: number) => (Number.isFinite(n) ? `${Math.round(n)}` : "–");
export const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)}`;
/** `median (min–max, cv%)` for a table cell. */
export const cell = (s: Spread) =>
  `${ms(s.median)} (${ms(s.min)}–${ms(s.max)}, ${s.cv.toFixed(0)}%)`;
