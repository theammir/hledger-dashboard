// Dashboard state of ADR 0016: the date range and the variables widgets set by
// clicking. It lives in the URL hash after the tab name
// (`#dashboard?range=ytd&v.focus=…`), so the back button undoes a focus and a
// view can be shared. Pure functions; the components hold the reactive copy.
import type { WidgetDefinition } from "@hledger-dashboard/server/widget";

export interface DateRange {
  from: string;
  to: string;
}
/** A range variable (from two columns) or a value variable (from one). */
export type Variable = DateRange | string | number;
export type Variables = Record<string, Variable>;

export const QUICK_RANGES = {
  month: "This month",
  "last-month": "Last month",
  ytd: "Year to date",
  "last-year": "Last year",
  "12m": "Last 12 months",
  all: "All",
} as const;
export type QuickRange = keyof typeof QUICK_RANGES;
/** A quick choice stays relative (a shared "ytd" link is YTD when opened); custom is fixed. */
export type RangeChoice = QuickRange | DateRange;

export interface DashboardState {
  range: RangeChoice;
  vars: Variables;
}

export const DEFAULT_STATE: DashboardState = { range: "all", vars: {} };

const ISO_RANGE = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/;

export function isRange(value: Variable | undefined): value is DateRange {
  return typeof value === "object" && value !== null;
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}
function utc(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m, d));
}

/** Dates of a range choice. `today` is an ISO date; `span` is the journal's, or null. */
export function resolveRange(
  choice: RangeChoice,
  today: string,
  span: DateRange | null,
): DateRange {
  if (typeof choice === "object") return choice;
  const t = new Date(`${today}T00:00:00Z`);
  const y = t.getUTCFullYear();
  const m = t.getUTCMonth();
  switch (choice) {
    case "month":
      return { from: iso(utc(y, m, 1)), to: today };
    case "last-month":
      return { from: iso(utc(y, m - 1, 1)), to: iso(utc(y, m, 0)) };
    case "ytd":
      return { from: `${y}-01-01`, to: today };
    case "last-year":
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    case "12m":
      return { from: iso(utc(y - 1, m, t.getUTCDate() + 1)), to: today };
    case "all":
      return span ?? { from: iso(utc(y, m, 1)), to: today };
  }
}

function formatVariable(value: Variable): string {
  return isRange(value) ? `${value.from}..${value.to}` : String(value);
}

/** `range=ytd&v.focus=2025-03-01..2025-03-31&v.account=Expenses:Food` */
export function toQuery(state: DashboardState): string {
  const params = new URLSearchParams();
  params.set("range", formatVariable(state.range));
  for (const [name, value] of Object.entries(state.vars)) {
    params.set(`v.${name}`, formatVariable(value));
  }
  return params.toString();
}

/** Unknown or malformed parts fall back to the defaults instead of failing. */
export function fromQuery(query: string): DashboardState {
  const params = new URLSearchParams(query);
  const raw = params.get("range") ?? "";
  const custom = ISO_RANGE.exec(raw);
  const range: RangeChoice =
    raw in QUICK_RANGES
      ? (raw as QuickRange)
      : custom?.[1] && custom[2]
        ? { from: custom[1], to: custom[2] }
        : DEFAULT_STATE.range;
  const vars: Variables = {};
  for (const [key, value] of params) {
    if (!key.startsWith("v.") || value === "") continue;
    const r = ISO_RANGE.exec(value);
    vars[key.slice(2)] = r?.[1] && r[2] ? { from: r[1], to: r[2] } : value;
  }
  return { range, vars };
}

/** Drops the range variables: they focus a part of the old range. */
export function withRange(state: DashboardState, range: RangeChoice): DashboardState {
  return {
    range,
    vars: Object.fromEntries(Object.entries(state.vars).filter(([, v]) => !isRange(v))),
  };
}

export function withVars(
  state: DashboardState,
  changes: Record<string, Variable | null>,
): DashboardState {
  const vars = { ...state.vars };
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) delete vars[name];
    else vars[name] = value;
  }
  return { ...state, vars };
}

type Def = Pick<WidgetDefinition, "follows" | "interactions" | "query">;
type Row = Record<string, unknown>;

/**
 * What a widget is bound to: the followed range variable when set, else the
 * dashboard range; followed value variables override the parameter defaults,
 * converted to the default's type so the SQL sees a number where it expects one.
 */
export function bindings(
  def: Def,
  range: DateRange,
  vars: Variables,
): { range: DateRange; params: Record<string, string | number>; following: string[] } {
  const following: string[] = [];
  const followed = def.follows?.range ? vars[def.follows.range] : undefined;
  if (def.follows?.range && isRange(followed)) following.push(def.follows.range);
  const params: Record<string, string | number> = {};
  for (const name of def.follows?.values ?? []) {
    const value = vars[name];
    if (value === undefined || isRange(value)) continue;
    const fallback = def.query.params?.[name];
    params[name] = typeof fallback === "number" ? Number(value) : String(value);
    following.push(name);
  }
  return { range: isRange(followed) ? followed : range, params, following };
}

function toValue(value: unknown): string | number {
  return typeof value === "number" ? value : String(value);
}

/** The variables a click on `row` sets, or null when the widget sets none. */
export function selection(def: Def, row: Row): Record<string, Variable> | null {
  const set = def.interactions?.select?.set;
  if (!set) return null;
  const out: Record<string, Variable> = {};
  for (const [name, source] of Object.entries(set)) {
    out[name] =
      typeof source === "string"
        ? toValue(row[source])
        : { from: String(row[source.from]), to: String(row[source.to]) };
  }
  return out;
}

function same(a: Variable | undefined, b: Variable): boolean {
  if (isRange(a) && isRange(b)) return a.from === b.from && a.to === b.to;
  return a !== undefined && String(a) === String(b);
}

/** Index of the row whose click set the current variables, or -1. */
export function selectedIndex(def: Def, rows: Row[], vars: Variables): number {
  return rows.findIndex((row) => {
    const sel = selection(def, row);
    return sel !== null && Object.entries(sel).every(([name, v]) => same(vars[name], v));
  });
}

/** A click sets the row's variables; clicking the selected row again clears them. */
export function clickChanges(
  def: Def,
  row: Row,
  vars: Variables,
): Record<string, Variable | null> | null {
  const sel = selection(def, row);
  if (!sel) return null;
  const selected = Object.entries(sel).every(([name, v]) => same(vars[name], v));
  return selected ? Object.fromEntries(Object.keys(sel).map((name) => [name, null])) : sel;
}

export function describe(value: Variable): string {
  return isRange(value) ? `${value.from} – ${value.to}` : String(value);
}
