// The widget format of ADR 0013, amended by ADRs 0016, 0018 and 0019; described for people and
// LLMs in tasks/task2/domain.md ("Widget format"). Shared with web/ (package
// export "./widget").
import { z } from "zod";
import type { FieldError } from "./errors.ts";
import { BUCKETS } from "./period.ts";
import { stringColumns, stringProblem } from "./templates.ts";

export const RESERVED_PARAMS = ["from", "to", "currency", "bucket"] as const;
const LAST = /^([1-9]\d{0,2})([DWMY])$/;

export const WindowSchema = z.union([
  z.literal("inherit"),
  z.literal("ytd"),
  z.object({ last: z.string().regex(LAST, "use <n><D|W|M|Y>, e.g. 12M") }),
]);
export const WindowChoiceSchema = z.union([
  z.literal("inherit"),
  z.literal("ytd"),
  z.string().regex(LAST, "use inherit, ytd or <n><D|W|M|Y>"),
]);

export const GridSchema = z
  .object({
    x: z.int().min(0).max(11),
    y: z.int().min(0).max(200),
    w: z.int().min(1).max(12),
    h: z.int().min(1).max(24),
    /** Values of a repeated widget (ADR 0018) whose copies the author hid. */
    hidden: z.array(z.string()).max(500).optional(),
  })
  .refine((g) => g.x + g.w <= 12, { message: "x + w must fit the 12-column grid", path: ["w"] });

const ParamName = z.string().regex(/^[a-z_][a-z0-9_]*$/);
const VariableName = z.string().regex(/^[a-z_][a-z0-9_]*$/, "use lower_snake_case");
const Column = z.string().min(1);
const BucketSchema = z.enum(BUCKETS);
/** A variable set from the clicked row: a range from two columns, or a value from one. */
const SetFromRow = z.union([Column, z.object({ from: Column, to: Column })]);
const ParamValue = z.union([z.string(), z.number()]);
const Json = z.record(z.string(), z.unknown());

/** Every string leaf of a JSON value, with its path. */
function strings(value: unknown, path: (string | number)[] = []): [string, (string | number)[]][] {
  if (typeof value === "string") return [[value, path]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, [...path, i]));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => strings(v, [...path, k]));
  }
  return [];
}

export const WidgetDefinitionSchema = z
  .object({
    title: z.string().min(1).max(80),
    window: WindowSchema.default("inherit"),
    windowChoices: z.array(WindowChoiceSchema).min(2).optional(),
    bucket: BucketSchema.optional(),
    bucketChoices: z.array(BucketSchema).min(2).optional(),
    follows: z
      .object({
        range: VariableName.optional(),
        values: z.array(VariableName).optional(),
      })
      .optional(),
    query: z.object({
      sql: z.string().min(1).max(20_000),
      params: z.record(ParamName, ParamValue).optional(),
    }),
    view: z.object({
      echarts: Json,
      seriesFor: z.object({ column: z.string().min(1), template: Json }).optional(),
      /** One tile per distinct value of `column`, each drawn from its own rows (ADR 0018). */
      repeat: z.object({ column: Column }).optional(),
    }),
    interactions: z
      .object({
        drilldown: z.object({ param: ParamName, from: Column, when: Column.optional() }).optional(),
        select: z.object({ set: z.record(VariableName, SetFromRow) }).optional(),
      })
      .optional(),
  })
  .superRefine((def, ctx) => {
    for (const name of Object.keys(def.query.params ?? {})) {
      if ((RESERVED_PARAMS as readonly string[]).includes(name)) {
        ctx.addIssue({
          code: "custom",
          path: ["query", "params", name],
          message: `$${name} is set by the dashboard`,
        });
      }
    }
    if (def.bucketChoices && !def.bucket) {
      ctx.addIssue({
        code: "custom",
        path: ["bucket"],
        message: "bucketChoices needs a default bucket",
      });
    }
    if (def.bucket && def.bucketChoices && !def.bucketChoices.includes(def.bucket)) {
      ctx.addIssue({
        code: "custom",
        path: ["bucketChoices"],
        message: "include the default bucket",
      });
    }
    for (const name of def.follows?.values ?? []) {
      if (!(name in (def.query.params ?? {}))) {
        ctx.addIssue({
          code: "custom",
          path: ["follows", "values"],
          message: `declare $${name} with a default in query.params`,
        });
      }
    }
    for (const name of Object.keys(def.interactions?.select?.set ?? {})) {
      const followed = def.follows?.range === name || (def.follows?.values ?? []).includes(name);
      if (followed) {
        ctx.addIssue({
          code: "custom",
          path: ["interactions", "select", "set", name],
          message: `a widget cannot set and follow "${name}"`,
        });
      }
    }
    const param = def.interactions?.drilldown?.param;
    if (param !== undefined && !(param in (def.query.params ?? {}))) {
      ctx.addIssue({
        code: "custom",
        path: ["interactions", "drilldown", "param"],
        message: `declare $${param} with a default in query.params`,
      });
    }
  });

/**
 * Keys the schema does not know, which zod would drop without a word, and a view
 * that draws nothing. Checked on the raw input, before parsing strips them.
 */
// FEEDBACK(task2): the assistant put `series` next to `view.echarts` instead of
// inside it; the check passed and the pie drew nothing.
// See tasks/task2/ai/27-feedback-breakdown-draws-nothing.md
export function shapeProblems(input: unknown): FieldError[] {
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
  const view = def.view as { echarts?: Record<string, unknown>; seriesFor?: unknown } | undefined;
  const echarts = view?.echarts;
  if (echarts && typeof echarts === "object" && !view?.seriesFor) {
    const series = [echarts.series ?? []].flat();
    const graphic = [echarts.graphic ?? []].flat();
    if (series.length === 0 && graphic.length === 0) {
      problems.push({
        path: "view.echarts",
        message: "no series and no graphic, so the widget draws nothing",
      });
    }
  }
  return problems;
}

/**
 * Formatters and templates in the view that the dashboard cannot fill. Checked when
 * a widget is saved, not in the schema: the state store parses every stored row
 * with the schema, so a rule added there later would make widgets saved before it
 * unreadable and stop the server at startup.
 */
export function viewProblems(def: WidgetDefinition): FieldError[] {
  const texts = [
    ...strings(def.title, ["title"]),
    ...strings(def.view.echarts, ["view", "echarts"]),
    ...strings(def.view.seriesFor?.template, ["view", "seriesFor", "template"]),
  ];
  const unfilled = texts.flatMap(([text, path]) => {
    const message = stringProblem(text);
    return message ? [{ path: path.join("."), message }] : [];
  });
  return [...unfilled, ...axisProblems(def)];
}

/** Series that ECharts draws on an x/y grid, unless they name another coordinate system. */
const CARTESIAN = new Set([
  "line",
  "bar",
  "scatter",
  "effectScatter",
  "pictorialBar",
  "candlestick",
  "boxplot",
]);

/** The view's series, with the path to each; a `seriesFor` template stands for its copies. */
export function viewSeries(
  def: WidgetDefinition,
): Array<{ series: CartesianSeries; path: string }> {
  return [
    ...[def.view.echarts.series ?? []]
      .flat()
      .map((s, i) => ({ series: s as CartesianSeries, path: `view.echarts.series.${i}` })),
    ...(def.view.seriesFor
      ? [
          {
            series: def.view.seriesFor.template as CartesianSeries,
            path: "view.seriesFor.template",
          },
        ]
      : []),
  ];
}

export interface CartesianSeries {
  type?: unknown;
  coordinateSystem?: unknown;
  xAxisIndex?: unknown;
  yAxisIndex?: unknown;
  encode?: { x?: unknown; y?: unknown };
}

export const onGrid = (s: CartesianSeries) =>
  typeof s.type === "string" &&
  CARTESIAN.has(s.type) &&
  (s.coordinateSystem === undefined || s.coordinateSystem === "cartesian2d");

/**
 * A bar, line or scatter series needs an xAxis and a yAxis: without them ECharts
 * throws ("xAxis "0" not found") and the tile stays empty.
 */
// FEEDBACK(task2): the assistant's horizontal bar chart had no axes and drew nothing.
// See tasks/task2/ai/36-feedback-bar-without-axes.md
function axisProblems(def: WidgetDefinition): FieldError[] {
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
}

/** Column names a series' `encode` reads: `{x: "date", y: ["a", "b"]}`. */
function encodeColumns(series: unknown): string[] {
  const encode = (series as { encode?: unknown } | null)?.encode;
  if (!encode || typeof encode !== "object") return [];
  return Object.values(encode).flatMap((v) =>
    typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((c) => typeof c === "string") : [],
  );
}

/** Columns the definition reads from query rows; each must be in the query's result. */
export function referencedColumns(def: WidgetDefinition): string[] {
  const columns = new Set<string>();
  const drilldown = def.interactions?.drilldown;
  if (drilldown) {
    columns.add(drilldown.from);
    if (drilldown.when) columns.add(drilldown.when);
  }
  for (const source of Object.values(def.interactions?.select?.set ?? {})) {
    if (typeof source === "string") columns.add(source);
    else {
      columns.add(source.from);
      columns.add(source.to);
    }
  }
  if (def.view.seriesFor) columns.add(def.view.seriesFor.column);
  if (def.view.repeat) columns.add(def.view.repeat.column);
  const series = [def.view.echarts.series ?? []].flat();
  for (const s of [...series, def.view.seriesFor?.template]) {
    for (const c of encodeColumns(s)) columns.add(c);
  }
  for (const [text] of [
    ...strings(def.title),
    ...strings(def.view.echarts),
    ...strings(def.view.seriesFor?.template),
  ]) {
    for (const c of stringColumns(text)) columns.add(c);
  }
  return [...columns];
}

export const WidgetOriginSchema = z.enum(["preset", "user", "llm"]);

export type WidgetDefinitionInput = z.input<typeof WidgetDefinitionSchema>;
export type WidgetDefinition = z.output<typeof WidgetDefinitionSchema>;
export type Grid = z.infer<typeof GridSchema>;
export type WidgetOrigin = z.infer<typeof WidgetOriginSchema>;

export interface Widget {
  id: string;
  /** The section it sits in; `grid` is inside that section's own grid (ADR 0019). */
  sectionId: string;
  definition: WidgetDefinition;
  grid: Grid;
  origin: WidgetOrigin;
  version: number;
  updatedAt: string;
}

/** What the section editor sets; the order on the page is moved separately. */
export const SectionInputSchema = z.object({
  title: z.string().trim().min(1).max(80),
  /** The section opens collapsed; folding it on the page is not saved. */
  collapsed: z.boolean(),
});
export type SectionInput = z.infer<typeof SectionInputSchema>;

/** A titled part of the dashboard with its own 12-column grid (ADR 0019). */
export interface Section extends SectionInput {
  id: string;
  /** Order on the page, ascending. */
  position: number;
  version: number;
  updatedAt: string;
}
