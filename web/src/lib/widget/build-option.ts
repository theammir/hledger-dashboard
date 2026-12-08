// Turns a widget definition plus query rows into an ECharts option (ADR 0013).
// Adds the four things plain ECharts JSON cannot express: named formatters,
// value templates, seriesFor, and data shapes for series that ignore `dataset`.
// A repeated widget (ADR 0018) builds one option per copy, from that copy's rows.
import type { WidgetDefinition } from "@hledger-dashboard/server/widget";
import { type FormatName, formatters } from "./format.ts";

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

const TEMPLATE = /\{\{(last|first|params)\.([A-Za-z0-9_]+)(?:\|(money|compact|percent))?\}\}/g;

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
    if ((series.type === "sankey" || series.type === "graph") && series.encode)
      linksAndNodes(series, context.rows);
    if ((series.type === "sunburst" || series.type === "treemap") && series.encode)
      tree(series, context.rows);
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
    return fillTemplates(leaf, context);
  }) as Json;
  filled.backgroundColor = "transparent";
  return filled;
}
