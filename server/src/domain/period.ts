import { ValidationError } from "./errors.ts";

/** Bucket sizes a widget can group by (ADR 0016). */
export const BUCKETS = ["day", "week", "month", "quarter", "year"] as const;
export type Bucket = (typeof BUCKETS)[number];

/** Inclusive ISO dates (YYYY-MM-DD). */
export interface DateRange {
  from: string;
  to: string;
}

export type WindowSpec = "inherit" | "ytd" | { last: string };
/** "inherit", "ytd" or <n><D|W|M|Y>, e.g. "1W", "12M", "5Y". */
export type WindowChoice = string;

export const LAST_PATTERN = /^([1-9]\d{0,2})([DWMY])$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  return ISO_DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const toIso = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  const date = toDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return toIso(date);
}

/** Adds months, clamping to the last day of the target month (Mar 31 − 1M = Feb 28). */
export function addMonths(iso: string, months: number): string {
  const date = toDate(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return toIso(date);
}

export function resolveWindow(range: DateRange, window: WindowSpec): DateRange {
  if (window === "inherit") return range;
  if (window === "ytd") return { from: `${range.to.slice(0, 4)}-01-01`, to: range.to };
  const match = LAST_PATTERN.exec(window.last);
  if (!match) throw new ValidationError(`A window must look like 12M or 1W, got "${window.last}"`);
  const n = Number(match[1]);
  const from =
    match[2] === "D"
      ? addDays(range.to, 1 - n)
      : match[2] === "W"
        ? addDays(range.to, 1 - 7 * n)
        : addDays(addMonths(range.to, match[2] === "M" ? -n : -12 * n), 1);
  return { from, to: range.to };
}

export function windowFromChoice(choice: WindowChoice): WindowSpec {
  return choice === "inherit" || choice === "ytd" ? choice : { last: choice };
}
