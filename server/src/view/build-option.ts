// Turns a widget definition plus query rows into an ECharts option (ADR 0013).
// The browser draws with it, and the server draws with it to check a widget
// (ADR 0027), so both see the same chart. Shared with web/ (package export "./view").
// Adds what plain ECharts JSON cannot express: named formatters, value templates,
// label templates with a formatted column, seriesFor, and data shapes for series
// that ignore `dataset`.
// A repeated widget (ADR 0018) builds one option per copy, from that copy's rows.
import { hasFormattedColumn, TEMPLATE } from "../domain/templates.ts";
import type { WidgetDefinition } from "../domain/widget.ts";
import { encodedNumber, type FormatName, formatters } from "./format.ts";

type Row = Record<string, unknown>;
type Json = Record<string, unknown>;
export interface RenderContext {
  rows: Row[];
  params: Record<string, string | number>;
  currency: string;
  /** Index of the row whose click set the dashboard variables (ADR 0016), if any. */
  selected?: number | undefined;
  /** The value of this copy of a repeated widget (ADR 0018); its rows are `rows`. */
  repeat?: string | undefined;
}

/**
 * Fills value templates in a string: `{{last.<column>}}`, `{{first.<column>}}`,
 * `{{params.<name>}}` with an optional format, and `{{repeat}}`. Also used for
 * the tile title.
 */
export function fillTemplates(text: string, context: Omit<RenderContext, "selected">): string {
  if (!text.includes("{{")) return text;
  const format = formatters(context.currency);
  const last = context.rows.at(-1) ?? {};
  const first = context.rows[0] ?? {};
  return text
    .replaceAll("{{repeat}}", context.repeat ?? "—")
    .replace(TEMPLATE, (_, scope: string, key: string, fmt?: FormatName) => {
      const source: Record<string, unknown> =
        scope === "last" ? last : scope === "first" ? first : context.params;
      const value = source[key];
      if (fmt) return format[fmt](value);
      return value === null || value === undefined ? "—" : String(value);
    });
}

function walk(value: unknown, fn: (leaf: unknown) => unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => walk(v, fn));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, fn)]));
  }
  return fn(value);
}

/**
 * Series types whose data ECharts does not read from a dataset, and how the rows
 * are turned into it: links between named nodes, or a tree. The assistant's guide
 * names each of them (server/test/assist-prompt.test.ts).
 */
export const SHAPED_SERIES = {
  sankey: "links",
  graph: "links",
  sunburst: "tree",
  treemap: "tree",
} as const;

function linksAndNodes(series: Json, rows: Row[]): void {
  const {
    source = "source",
    target = "target",
    value = "value",
  } = series.encode as Record<string, string>;
  series.links = rows.map((r) => ({ source: r[source], target: r[target], value: r[value] }));
  series.data = [...new Set(rows.flatMap((r) => [r[source], r[target]]))].map((name) => ({ name }));
  delete series.encode;
}

function tree(series: Json, rows: Row[]): void {
  const { path = "path", value = "value" } = series.encode as Record<string, string>;
  type Node = { name: string; value?: unknown; children?: Node[] };
  const root: Node[] = [];
  for (const row of rows) {
    let level = root;
    const parts = String(row[path] ?? "").split(":");
    parts.forEach((name, i) => {
      let node = level.find((n) => n.name === name);
      if (!node) {
        node = { name };
        level.push(node);
      }
      if (i === parts.length - 1) node.value = row[value];
      else level = node.children ??= [];
    });
  }
  series.data = root;
  delete series.encode;
}

/**
 * Deep copy of JSON data. Not structuredClone: the definition comes from Svelte
 * state, which is a Proxy, and structuredClone throws DataCloneError on proxies.
 */
function copyJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Marks the selected row: a shaded band on the x axis for charts with one, so
 * every stacked bar of that period is covered; otherwise ECharts' own select
 * state, which the tile then dispatches.
 */
function highlight(option: Json, row: Row): void {
  const first = [option.series ?? []].flat()[0] as Json | undefined;
  if (!first) return;
  const x = (first.encode as Record<string, string> | undefined)?.x;
  if (x !== undefined) {
    first.markArea = {
      silent: true,
      itemStyle: { color: "rgba(255, 255, 255, 0.12)" },
      data: [[{ xAxis: row[x] }, { xAxis: row[x] }]],
    };
    // FEEDBACK(task2): after the assistant narrowed Cash flow, the band no longer
    // covered the clicked bar. On a category axis ECharts places a bar's markArea at
    // the axis ticks, and with fewer ticks than bars (thinned out to fit the width)
    // the band lands between the wrong ticks or shrinks to nothing; resizing changes
    // the thinning. A tick per category keeps the band on its bar at every width.
    // See tasks/task2/ai/37-feedback-focus-band-after-resize.md
    const axis = [option.xAxis ?? []].flat()[0] as Json | undefined;
    if (axis && (axis.type ?? "category") === "category") {
      const tick = (axis.axisTick ?? {}) as Json;
      axis.axisTick = { ...tick, interval: tick.interval ?? 0 };
    }
  } else {
    first.selectedMode ??= "single";
  }
}

export function buildOption(
  definition: Pick<WidgetDefinition, "view">,
  context: RenderContext,
): Json {
  const format = formatters(context.currency);
  const option = copyJson(definition.view.echarts) as Json;
  const datasets: Json[] = [{ source: context.rows }];

  const seriesFor = definition.view.seriesFor;
  if (seriesFor) {
    const values = [...new Set(context.rows.map((r) => r[seriesFor.column]))];
    option.series = values.map((value, i) => {
      datasets.push({
        transform: { type: "filter", config: { dimension: seriesFor.column, "=": value } },
      });
      return { ...copyJson(seriesFor.template), name: String(value), datasetIndex: i + 1 };
    });
  }
  option.dataset = datasets;

  for (const series of [option.series ?? []].flat() as Json[]) {
    if (!series.encode) continue;
    const shape = SHAPED_SERIES[series.type as keyof typeof SHAPED_SERIES];
    if (shape === "links") linksAndNodes(series, context.rows);
    if (shape === "tree") tree(series, context.rows);
  }

  const selectedRow = context.selected === undefined ? undefined : context.rows[context.selected];
  if (selectedRow) highlight(option, selectedRow);

  const filled = walk(option, (leaf) => {
    if (typeof leaf !== "string") return leaf;
    if (leaf.startsWith("$fmt:")) {
      const name = leaf.slice(5) as FormatName;
      const fn = format[name];
      if (!fn)
        throw new Error(`Unknown formatter ${leaf}; use $fmt:money, $fmt:compact or $fmt:percent`);
      return fn;
    }
    if (hasFormattedColumn(leaf)) return labelFormatter(leaf, format, context.rows);
    return fillTemplates(leaf, context);
  }) as Json;
  filled.backgroundColor = "transparent";
  return filled;
}

/** ECharts' callback params, as far as a label template reads them. */
interface LabelParams {
  seriesName?: string;
  name?: string;
  value?: unknown;
  percent?: number;
  dimensionNames?: string[];
}

const LABEL_TOKEN = /\{(a|b|c|d|name)\}|\{@([^}|[][^}|]*)(?:\|(money|compact|percent))?\}/g;

/**
 * A label template with a formatted column, `"{b}: {@amount|money} ({d}%)"`, as a
 * formatter function: ECharts fills `{@amount}` itself but cannot format it. The
 * function fills the same placeholders ECharts does: {a} the series, {b} the name,
 * {c} the value, {d} a pie's percent, and {@column} with an optional format.
 * A legend's formatter gets only the item's name (`{name}` in ECharts), so its row
 * is the first one with a cell equal to that name.
 */
// FEEDBACK(task2): the author wanted "Housing: 694,498 UAH" on the pie, which a
// whole "$fmt:money" label cannot show. See tasks/task2/ai/25-label-money-and-focus.md
// A legend formatter showed ": —" because legends pass a name, not params.
// See tasks/task2/ai/26-feedback-pie-legend-and-layout.md
export function labelFormatter(
  template: string,
  format: Record<FormatName, (value: unknown) => string>,
  rows: readonly Row[] = [],
): (params: LabelParams | LabelParams[] | string) => string {
  return (input) => {
    const params: LabelParams =
      typeof input === "string"
        ? { name: input, value: rows.find((r) => Object.values(r).includes(input)) }
        : ((Array.isArray(input) ? input[0] : input) ?? {});
    const row = params.value;
    const cell = (column: string): unknown => {
      if (Array.isArray(row)) {
        const index = params.dimensionNames?.indexOf(column) ?? -1;
        return index >= 0 ? row[index] : undefined;
      }
      return row && typeof row === "object" ? (row as Row)[column] : undefined;
    };
    const missing = (value: unknown) =>
      value === null || value === undefined ? "—" : String(value);
    return template.replace(
      LABEL_TOKEN,
      (_, letter?: string, column?: string, fmt?: FormatName) => {
        if (column !== undefined) return fmt ? format[fmt](cell(column)) : missing(cell(column));
        if (letter === "a") return params.seriesName ?? "";
        if (letter === "b" || letter === "name") return params.name ?? "";
        if (letter === "d") return params.percent === undefined ? "" : String(params.percent);
        return missing(encodedNumber(params));
      },
    );
  };
}
