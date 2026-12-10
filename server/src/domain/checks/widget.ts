// Checks of one widget definition, by stage (ADR 0027). Each entry is a rule
// written after a failure was seen; the draw (checks/draw.ts) catches what none of
// them knows. A rule here that matches gives the model a precise fix, and runs
// before the draw, so the draw's generic finding is not reached.
import type { FieldError } from "../errors.ts";
import { stringProblem } from "../templates.ts";
import {
  onGrid,
  RESERVED_PARAMS,
  referencedColumns,
  strings,
  viewSeries,
  type WidgetDefinition,
  WidgetDefinitionSchema,
} from "../widget.ts";
import { ALWAYS, type Check } from "./check.ts";

type Row = Record<string, unknown>;
/** A query's result, or why it did not run. */
export type QueryOutcome = { columns: string[]; rows: Row[] } | { error: string };

export interface InputSubject {
  /** The definition as sent, before the schema drops keys it does not know. */
  input: unknown;
}
export interface DefinitionSubject {
  definition: WidgetDefinition;
}
export interface RowsSubject {
  definition: WidgetDefinition;
  /** The query over the sample range: the journal's last year. */
  result: QueryOutcome;
}
export interface DrillSubject {
  definition: WidgetDefinition;
  /** The value of the first clickable row, which the drill-down was opened with. */
  value: string;
  next: QueryOutcome;
}

// FEEDBACK(task2): the assistant put `series` next to `view.echarts` instead of
// inside it; the check passed and the pie drew nothing.
// See tasks/task2/ai/27-feedback-breakdown-draws-nothing.md
const unknownKey: Check<InputSubject> = {
  id: "input.unknown-key",
  severity: ALWAYS,
  run({ input }) {
    if (!input || typeof input !== "object") return [];
    const def = input as Record<string, unknown>;
    const problems: FieldError[] = [];
    const stray = (value: unknown, known: readonly string[], path: string, hint = "") => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return;
      for (const key of Object.keys(value)) {
        if (!known.includes(key)) {
          problems.push({
            path: path ? `${path}.${key}` : key,
            message: `unknown key "${key}"${hint ? `; ${hint}` : ""}`,
          });
        }
      }
    };
    const shape = WidgetDefinitionSchema.shape;
    stray(def, Object.keys(shape), "");
    stray(def.query, Object.keys(shape.query.shape), "query");
    stray(
      def.view,
      Object.keys(shape.view.shape),
      "view",
      "ECharts options (series, xAxis, legend, …) go inside view.echarts",
    );
    stray(def.interactions, ["drilldown", "select"], "interactions");
    return problems;
  },
};

const nothingToDraw: Check<InputSubject> = {
  id: "input.nothing-to-draw",
  severity: ALWAYS,
  run({ input }) {
    const view = (input as { view?: unknown } | null)?.view as
      | { echarts?: Record<string, unknown>; seriesFor?: unknown }
      | undefined;
    const echarts = view?.echarts;
    if (!echarts || typeof echarts !== "object" || view?.seriesFor) return [];
    const series = [echarts.series ?? []].flat();
    const graphic = [echarts.graphic ?? []].flat();
    return series.length === 0 && graphic.length === 0
      ? [{ path: "view.echarts", message: "no series and no graphic, so the widget draws nothing" }]
      : [];
  },
};

/**
 * Formatters and templates in the view that the dashboard cannot fill. Not in the
 * schema: the state store parses every stored row with it, so a rule added there
 * later would make widgets saved before it unreadable and stop the server.
 */
// FEEDBACK(task2): see tasks/task2/ai/21-feedback-startup-crash.md
const viewString: Check<DefinitionSubject> = {
  id: "definition.view-string",
  severity: ALWAYS,
  run({ definition: def }) {
    const texts = [
      ...strings(def.title, ["title"]),
      ...strings(def.view.echarts, ["view", "echarts"]),
      ...strings(def.view.seriesFor?.template, ["view", "seriesFor", "template"]),
    ];
    return texts.flatMap(([text, path]) => {
      const message = stringProblem(text);
      return message ? [{ path: path.join("."), message }] : [];
    });
  },
};

/**
 * A bar, line or scatter series needs an xAxis and a yAxis: without them ECharts
 * throws ("xAxis "0" not found") and the tile stays empty. The draw would catch it
 * too; this says how to fix it.
 */
// FEEDBACK(task2): the assistant's horizontal bar chart had no axes and drew nothing.
// See tasks/task2/ai/36-feedback-bar-without-axes.md
const axesMissing: Check<DefinitionSubject> = {
  id: "definition.axes-missing",
  severity: ALWAYS,
  run({ definition: def }) {
    const { echarts } = def.view;
    const missing = (["xAxis", "yAxis"] as const).filter((axis) => echarts[axis] === undefined);
    if (missing.length === 0) return [];
    return viewSeries(def)
      .filter(({ series }) => onGrid(series))
      .slice(0, 1)
      .map(({ series, path }) => ({
        path,
        message: `a ${String(series.type)} series needs ${missing.join(" and ")} in view.echarts; for horizontal bars: xAxis {type: "value"}, yAxis {type: "category"}`,
      }));
  },
};

/**
 * A query parameter (`$from`) means nothing in the view: buildOption fills only
 * `{{params.<name>}}`, so ECharts gets the text "$from" and draws nothing or throws
 * with a message that does not name it. Holds for any chart kind (ADR 0029).
 */
// FEEDBACK(task2): the dashboard's model wrote calendar.range: ["$from", "$to"] and
// got only ECharts' error back. See tasks/task2/ai/41-feedback-guide-every-widget-kind.md
const queryParameter: Check<DefinitionSubject> = {
  id: "definition.query-parameter",
  severity: ALWAYS,
  run({ definition: def }) {
    const names = [...RESERVED_PARAMS, ...Object.keys(def.query.params ?? {})];
    const texts = [
      ...strings(def.title, ["title"]),
      ...strings(def.view.echarts, ["view", "echarts"]),
    ];
    return texts.flatMap(([text, path]) => {
      const name = names.find((n) => new RegExp(`\\$${n}\\b`).test(text));
      return name
        ? [
            {
              path: path.join("."),
              message: `"$${name}" is a query parameter, which the view does not fill; write "{{params.${name}}}"`,
            },
          ]
        : [];
    });
  },
};

/**
 * A calendar needs its range: without one ECharts throws "Cannot read properties
 * of undefined (reading 'toString')", which does not say what is missing. The
 * range may be filled from the rows, so it follows the dashboard's range.
 */
// FEEDBACK(task2): in the eval, Haiku's calendar heatmap had no range and got only
// ECharts' error back. See tasks/task2/ai/40-feedback-eval-findings.md
const calendarRange: Check<DefinitionSubject> = {
  id: "definition.calendar-range",
  severity: ALWAYS,
  run({ definition: def }) {
    const calendars = [def.view.echarts.calendar ?? []].flat() as Array<Record<string, unknown>>;
    const series = [def.view.echarts.series ?? []].flat() as Array<{
      encode?: { time?: unknown };
    }>;
    const time = series.map((s) => s.encode?.time).find((c) => typeof c === "string") ?? "date";
    return calendars.flatMap((calendar, i) =>
      calendar && typeof calendar === "object" && calendar.range === undefined
        ? [
            {
              path: Array.isArray(def.view.echarts.calendar)
                ? `view.echarts.calendar.${i}`
                : "view.echarts.calendar",
              message: `a calendar needs range, e.g. range: ["{{first.${time}}}", "{{last.${time}}}"] from the query's first and last date, or a year such as "2025"`,
            },
          ]
        : [],
    );
  },
};

// FEEDBACK(task2): a cast error showed only in the preview; checks ran with LIMIT 0.
// See tasks/task2/ai/20-feedback-assistant-in-use.md
const queryFailed: Check<RowsSubject> = {
  id: "rows.query-failed",
  severity: ALWAYS,
  run: ({ result }) => ("error" in result ? [{ path: "query.sql", message: result.error }] : []),
};

const missingColumn: Check<RowsSubject> = {
  id: "rows.missing-column",
  severity: ALWAYS,
  run({ definition, result }) {
    if ("error" in result) return [];
    return referencedColumns(definition)
      .filter((c) => !result.columns.includes(c))
      .map((c) => ({ path: "query.sql", message: `no column "${c}" in the result` }));
  },
};

/**
 * A pie (any series with `encode.itemName`) gets one slice per row, so a name in
 * several rows splits one category into several slices, and the legend lists it
 * twice. A repeated widget (ADR 0018) draws each value's rows in its own tile.
 */
// FEEDBACK(task2): the assistant grouped spending by (category, account), so
// "Housing" came out as two slices. See tasks/task2/ai/26-feedback-pie-legend-and-layout.md
const repeatedName: Check<RowsSubject> = {
  id: "rows.repeated-name",
  severity: ALWAYS,
  run({ definition, result }) {
    if ("error" in result) return [];
    const series = [definition.view.echarts.series ?? []].flat() as Array<{
      encode?: { itemName?: unknown };
    }>;
    const repeat = definition.view.repeat?.column;
    return series.flatMap((s, i) => {
      const column = s.encode?.itemName;
      if (typeof column !== "string") return [];
      const seen = new Set<string>();
      for (const row of result.rows) {
        const name = String(row[column] ?? "");
        const key = repeat ? `${String(row[repeat])}\u0000${name}` : name;
        if (seen.has(key)) {
          return [
            {
              path: `view.echarts.series.${i}.encode.itemName`,
              message: `"${name}" is in several rows, so it is drawn as several slices; return one row per "${column}" (GROUP BY it alone)`,
            },
          ];
        }
        seen.add(key);
      }
      return [];
    });
  },
};

const clickable = (definition: WidgetDefinition) => {
  const when = definition.interactions?.drilldown?.when;
  return (row: Row) => !when || Boolean(row[when]);
};

// FEEDBACK(task2): the assistant's has_children was false in every row, which
// turned the drill-down off. See tasks/task2/ai/26-feedback-pie-legend-and-layout.md
const neverClickable: Check<RowsSubject> = {
  id: "rows.never-clickable",
  severity: ALWAYS,
  run({ definition, result }) {
    const when = definition.interactions?.drilldown?.when;
    if ("error" in result || !when || result.rows.length === 0) return [];
    return result.rows.some((row) => Boolean(row[when]))
      ? []
      : [
          {
            path: "interactions.drilldown.when",
            message: `"${when}" is false in every row of the first level, so no row can be clicked`,
          },
        ];
  },
};

const emptyDrillValue: Check<RowsSubject> = {
  id: "rows.empty-drill-value",
  severity: ALWAYS,
  run({ definition, result }) {
    const drilldown = definition.interactions?.drilldown;
    if ("error" in result || !drilldown) return [];
    const empty = result.rows.find(
      (row) => clickable(definition)(row) && (row[drilldown.from] ?? "") === "",
    );
    return empty
      ? [
          {
            path: "interactions.drilldown",
            message: `a clickable row has an empty "${drilldown.from}", so a click opens nothing`,
          },
        ]
      : [];
  },
};

/**
 * Text on a value axis: ECharts reads "Housing" as no number and draws nothing. The
 * y axis is a value axis unless told otherwise, so horizontal bars (names on y) need
 * yAxis {type: "category"}.
 */
// FEEDBACK(task2): see tasks/task2/ai/36-feedback-bar-without-axes.md
const textOnValueAxis: Check<RowsSubject> = {
  id: "rows.text-on-value-axis",
  severity: ALWAYS,
  run({ definition, result }) {
    if ("error" in result) return [];
    const { echarts } = definition.view;
    return viewSeries(definition).flatMap(({ series, path }) => {
      if (!onGrid(series)) return [];
      return (["x", "y"] as const).flatMap((dim) => {
        const column = series.encode?.[dim];
        if (typeof column !== "string") return [];
        const name = dim === "x" ? "xAxis" : "yAxis";
        const index = Number(series[dim === "x" ? "xAxisIndex" : "yAxisIndex"] ?? 0);
        const axis = [echarts[name] ?? []].flat()[index] as { type?: unknown } | undefined;
        if (!axis) return [];
        const type = axis.type ?? (dim === "x" ? "category" : "value");
        if (type !== "value" && type !== "log") return [];
        const text = result.rows
          .map((row) => row[column])
          .find((v) => typeof v === "string" && Number.isNaN(Number(v)));
        if (text === undefined) return [];
        const want = /^\d{4}-\d{2}-\d{2}/.test(String(text))
          ? '"time" or "category"'
          : '"category"';
        return [
          {
            path: `${path}.encode.${dim}`,
            message: `"${column}" holds text ("${String(text)}"), but ${name} is a value axis, so nothing is drawn; set ${name}.type to ${want}`,
          },
        ];
      });
    });
  },
};

/** The row the drill-down is tried with: the first clickable one, if its value is set. */
export function drillValue(definition: WidgetDefinition, rows: readonly Row[]): string | null {
  const drilldown = definition.interactions?.drilldown;
  if (!drilldown) return null;
  const first = rows.find(clickable(definition));
  const value = first?.[drilldown.from];
  return value === undefined || value === null || value === "" ? null : String(value);
}

/**
 * A drill-down that leads nowhere: clicking a row must open a level whose rows are
 * different values. Found when the assistant's pie drilled from "Housing" into a
 * single "Housing"-looking slice whose click went back to the top, so every level
 * took two clicks back.
 */
// FEEDBACK(task2): see tasks/task2/ai/22-feedback-drilldown-twice.md
const drillLeadsNowhere: Check<DrillSubject> = {
  id: "drill.leads-nowhere",
  severity: ALWAYS,
  run({ definition, value, next }) {
    const drilldown = definition.interactions?.drilldown;
    if (!drilldown) return [];
    const path = "interactions.drilldown";
    if ("error" in next) {
      return [
        { path, message: `with $${drilldown.param} = "${value}" the query fails: ${next.error}` },
      ];
    }
    const messages = [];
    if (next.rows.length === 0) messages.push(`clicking "${value}" opens a level with no rows`);
    const isClickable = clickable(definition);
    if (next.rows.some((row) => isClickable(row) && String(row[drilldown.from] ?? "") === value)) {
      messages.push(
        `clicking "${value}" opens a level that offers "${value}" again; each level's "${drilldown.from}" must be the next, deeper value (e.g. the account path one level down)`,
      );
    }
    if (next.rows.some((row) => isClickable(row) && (row[drilldown.from] ?? "") === "")) {
      messages.push(`clicking "${value}" opens a level with an empty "${drilldown.from}"`);
    }
    return messages.map((message) => ({ path, message }));
  },
};

export const INPUT_CHECKS: readonly Check<InputSubject>[] = [unknownKey, nothingToDraw];
export const DEFINITION_CHECKS: readonly Check<DefinitionSubject>[] = [
  viewString,
  queryParameter,
  axesMissing,
  calendarRange,
];
export const ROWS_CHECKS: readonly Check<RowsSubject>[] = [
  queryFailed,
  missingColumn,
  repeatedName,
  neverClickable,
  emptyDrillValue,
  textOnValueAxis,
];
export const DRILL_CHECKS: readonly Check<DrillSubject>[] = [drillLeadsNowhere];
