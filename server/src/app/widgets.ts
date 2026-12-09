import { type FieldError, ValidationError } from "../domain/errors.ts";
import {
  addMonths,
  type Bucket,
  resolveWindow,
  type WindowChoice,
  windowFromChoice,
} from "../domain/period.ts";
import {
  type Grid,
  onGrid,
  referencedColumns,
  shapeProblems,
  viewProblems,
  viewSeries,
  type Widget,
  type WidgetDefinition,
  type WidgetDefinitionInput,
  WidgetDefinitionSchema,
  type WidgetOrigin,
} from "../domain/widget.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import { PRESET_SECTIONS, PRESETS } from "../presets/widgets.ts";
import { checkSection } from "./sections.ts";

export interface WidgetDataRequest {
  from: string;
  to: string;
  /** The tile's bucket choice; only for widgets that declare bucketChoices. */
  bucket?: Bucket | undefined;
  window?: WindowChoice | undefined;
  params?: Record<string, string | number> | undefined;
}

function parseDefinition(input: WidgetDefinitionInput): WidgetDefinition {
  const parsed = WidgetDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      "The widget definition is invalid",
      parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return parsed.data;
}

/**
 * Parameters for checking a query: the last year of the journal, so the check sees
 * rows even when the journal ends before today, and the widget's own defaults.
 */
export async function sampleParams(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  definition: WidgetDefinition,
  /** The dashboard's range, for the rows shown to the assistant (ADR 0022). */
  range?: { from: string; to: string },
) {
  const span = await deps.cache.span();
  const to = range?.to ?? span?.to ?? deps.clock.today();
  const yearBefore = addMonths(to, -12);
  const from = range?.from ?? (span && span.from > yearBefore ? span.from : yearBefore);
  return {
    from,
    to,
    currency: (await deps.state.getSettings()).mainCurrency,
    ...(definition.bucket ? { bucket: definition.bucket } : {}),
    ...definition.query.params,
  };
}

/**
 * Rows a chart cannot draw sensibly. A pie (any series with `encode.itemName`) gets
 * one slice per row, so a name in several rows splits one category into several
 * slices, and the legend lists it twice. And a drill-down whose rows are all
 * unclickable at the first level never opens.
 */
// FEEDBACK(task2): the assistant grouped spending by (category, account), so
// "Housing" came out as two slices, and its has_children was false everywhere.
// See tasks/task2/ai/26-feedback-pie-legend-and-layout.md
function rowProblems(
  definition: WidgetDefinition,
  rows: readonly Record<string, unknown>[],
): FieldError[] {
  const problems: FieldError[] = [];
  const series = [definition.view.echarts.series ?? []].flat() as Array<{
    encode?: { itemName?: unknown };
  }>;
  series.forEach((s, i) => {
    const column = s.encode?.itemName;
    if (typeof column !== "string") return;
    const seen = new Set<string>();
    let twice: string | undefined;
    // A repeated widget (ADR 0018) draws each value's rows in its own tile.
    const repeat = definition.view.repeat?.column;
    for (const row of rows) {
      const name = String(row[column] ?? "");
      const key = repeat ? `${String(row[repeat])}\u0000${name}` : name;
      if (seen.has(key)) {
        twice = name;
        break;
      }
      seen.add(key);
    }
    if (twice !== undefined) {
      problems.push({
        path: `view.echarts.series.${i}.encode.itemName`,
        message: `"${twice}" is in several rows, so it is drawn as several slices; return one row per "${column}" (GROUP BY it alone)`,
      });
    }
  });
  const drilldown = definition.interactions?.drilldown;
  if (
    drilldown?.when &&
    rows.length > 0 &&
    !rows.some((row) => Boolean(row[drilldown.when ?? ""]))
  ) {
    problems.push({
      path: "interactions.drilldown.when",
      message: `"${drilldown.when}" is false in every row of the first level, so no row can be clicked`,
    });
  }
  return [...problems, ...axisTypeProblems(definition, rows)];
}

/**
 * Text on a value axis: ECharts reads "Housing" as no number and draws nothing. The
 * y axis is a value axis unless told otherwise, so horizontal bars (names on y) need
 * yAxis {type: "category"}.
 */
// FEEDBACK(task2): see tasks/task2/ai/36-feedback-bar-without-axes.md
function axisTypeProblems(
  definition: WidgetDefinition,
  rows: readonly Record<string, unknown>[],
): FieldError[] {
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
      const text = rows
        .map((row) => row[column])
        .find((v) => typeof v === "string" && Number.isNaN(Number(v)));
      if (text === undefined) return [];
      const want = /^\d{4}-\d{2}-\d{2}/.test(String(text)) ? '"time" or "category"' : '"category"';
      return [
        {
          path: `${path}.encode.${dim}`,
          message: `"${column}" holds text ("${String(text)}"), but ${name} is a value axis, so nothing is drawn; set ${name}.type to ${want}`,
        },
      ];
    });
  });
}

/**
 * A drill-down that leads nowhere: clicking a row must open a level whose rows are
 * different values. Found when the assistant's pie drilled from "Housing" into a
 * single "Housing"-looking slice whose click went back to the top, so every level
 * took two clicks back. Runs the query once more with the first clickable row.
 */
async function drillProblems(
  deps: Pick<Deps, "cache">,
  definition: WidgetDefinition,
  rows: readonly Record<string, unknown>[],
  params: Record<string, string | number>,
): Promise<FieldError[]> {
  const drilldown = definition.interactions?.drilldown;
  if (!drilldown) return [];
  const clickable = (row: Record<string, unknown>) =>
    !drilldown.when || Boolean(row[drilldown.when]);
  const path = "interactions.drilldown";
  const empty = rows.find((row) => clickable(row) && (row[drilldown.from] ?? "") === "");
  if (empty) {
    return [
      {
        path,
        message: `a clickable row has an empty "${drilldown.from}", so a click opens nothing`,
      },
    ];
  }
  const first = rows.find(clickable);
  if (!first) return [];
  const value = String(first[drilldown.from]);
  const next = await deps.cache.describe(definition.query.sql, {
    ...params,
    [drilldown.param]: value,
  });
  if ("error" in next) {
    return [
      { path, message: `with $${drilldown.param} = "${value}" the query fails: ${next.error}` },
    ];
  }
  const messages = [];
  if (next.rows.length === 0) {
    messages.push(`clicking "${value}" opens a level with no rows`);
  }
  const again = next.rows.find(
    (row) => clickable(row) && String(row[drilldown.from] ?? "") === value,
  );
  if (again) {
    messages.push(
      `clicking "${value}" opens a level that offers "${value}" again; each level's "${drilldown.from}" must be the next, deeper value (e.g. the account path one level down)`,
    );
  }
  const blank = next.rows.find((row) => clickable(row) && (row[drilldown.from] ?? "") === "");
  if (blank) {
    messages.push(`clicking "${value}" opens a level with an empty "${drilldown.from}"`);
  }
  return messages.map((message) => ({ path, message }));
}

/**
 * Schema, view strings, then the query runs once: its columns must cover every column
 * the definition reads, and a drill-down must lead somewhere.
 */
export async function checked(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  input: WidgetDefinitionInput,
) {
  const definition = parseDefinition(input);
  const misshapen = shapeProblems(input);
  if (misshapen.length > 0) {
    throw new ValidationError("The widget definition has misplaced or unknown parts", misshapen);
  }
  const unfillable = viewProblems(definition);
  if (unfillable.length > 0) {
    throw new ValidationError(
      "The view has formatters or templates the dashboard cannot fill",
      unfillable,
    );
  }
  const params = await sampleParams(deps, definition);
  const { columns, rows } = await deps.cache.query(definition.query.sql, params);
  const missing = referencedColumns(definition).filter((c) => !columns.includes(c));
  if (missing.length > 0) {
    throw new ValidationError(
      "The widget reads columns its query does not return",
      missing.map((c) => ({ path: "query.sql", message: `no column "${c}" in the result` })),
    );
  }
  const drill = [
    ...rowProblems(definition, rows),
    ...(await drillProblems(deps, definition, rows, params)),
  ];
  if (drill.length > 0)
    throw new ValidationError("The widget's rows cannot be drawn as intended", drill);
  return definition;
}

/**
 * The same checks as `checked`, returned instead of thrown, for the assistant to
 * send back to the model (ADR 0020).
 */
export async function definitionProblems(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  input: unknown,
): Promise<FieldError[]> {
  const parsed = WidgetDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
  }
  const misshapen = shapeProblems(input);
  if (misshapen.length > 0) return misshapen;
  const unfillable = viewProblems(parsed.data);
  if (unfillable.length > 0) return unfillable;
  const params = await sampleParams(deps, parsed.data);
  const described = await deps.cache.describe(parsed.data.query.sql, params);
  if ("error" in described) return [{ path: "query.sql", message: described.error }];
  const missing = referencedColumns(parsed.data)
    .filter((c) => !described.columns.includes(c))
    .map((c) => ({ path: "query.sql", message: `no column "${c}" in the result` }));
  if (missing.length > 0) return missing;
  const rows = rowProblems(parsed.data, described.rows);
  if (rows.length > 0) return rows;
  return drillProblems(deps, parsed.data, described.rows, params);
}

/**
 * Variables this widget follows that no widget on the dashboard sets. Allowed,
 * since the setter may be added later, but worth telling whoever saved it.
 */
async function warnings(
  deps: Pick<Deps, "state">,
  id: string | null,
  definition: WidgetDefinition,
): Promise<string[]> {
  const others = (await deps.state.listWidgets()).filter((w) => w.id !== id);
  const set = new Set(
    [definition, ...others.map((w) => w.definition)].flatMap((d) =>
      Object.keys(d.interactions?.select?.set ?? {}),
    ),
  );
  const followed = [definition.follows?.range, ...(definition.follows?.values ?? [])];
  return followed
    .filter((name): name is string => name !== undefined && !set.has(name))
    .map((name) => `No widget sets "${name}" yet; until one does, the default applies.`);
}

export const listWidgets = (deps: Pick<Deps, "state">) => deps.state.listWidgets();

export async function createWidget(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  input: {
    sectionId: string;
    definition: WidgetDefinitionInput;
    grid: Grid;
    origin?: WidgetOrigin | undefined;
  },
): Promise<Widget & { warnings: string[] }> {
  await checkSection(deps, input.sectionId);
  const definition = await checked(deps, input.definition);
  const notes = await warnings(deps, null, definition);
  const widget = await deps.state.insertWidget({
    sectionId: input.sectionId,
    definition,
    grid: input.grid,
    origin: input.origin ?? "user",
  });
  return { ...widget, warnings: notes };
}

export async function updateWidget(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  id: string,
  input: { sectionId: string; definition: WidgetDefinitionInput; grid: Grid; version: number },
): Promise<Widget & { warnings: string[] }> {
  await deps.state.getWidget(id);
  await checkSection(deps, input.sectionId);
  const definition = await checked(deps, input.definition);
  const notes = await warnings(deps, id, definition);
  const widget = await deps.state.updateWidget(
    id,
    { sectionId: input.sectionId, definition, grid: input.grid },
    input.version,
  );
  return { ...widget, warnings: notes };
}

export const deleteWidget = (deps: Pick<Deps, "state">, id: string, version: number) =>
  deps.state.deleteWidget(id, version);

/** An empty dashboard gets the preset sections and widgets (ADR 0019). */
export async function seedPresets(deps: Pick<Deps, "state" | "clock" | "cache">): Promise<number> {
  const [widgets, sections] = await Promise.all([
    deps.state.listWidgets(),
    deps.state.listSections(),
  ]);
  if (widgets.length > 0 || sections.length > 0) return 0;
  const ids = new Map<string, string>();
  for (const { key, title, collapsed } of PRESET_SECTIONS) {
    ids.set(key, (await deps.state.insertSection({ title, collapsed })).id);
  }
  for (const preset of PRESETS) {
    await deps.state.insertWidget({
      sectionId: ids.get(preset.section) ?? "",
      definition: parseDefinition(preset.definition),
      grid: preset.grid,
      origin: "preset",
    });
  }
  return PRESETS.length;
}

/**
 * UC1/UC2: binds the range, the widget's window, its bucket and its own parameters.
 * Dashboard variables are resolved by the client (ADR 0016): a followed range
 * arrives as from/to, followed values as params.
 */
export async function runWidgetQuery(
  deps: Pick<Deps, "state" | "cache">,
  id: string,
  request: WidgetDataRequest,
) {
  const widget = await deps.state.getWidget(id);
  return runDefinitionQuery(deps, widget.definition, request, id);
}

/**
 * UC8: the rows of a widget the assistant's draft adds or changes, so the preview
 * works like a saved tile (ADR 0020). Only the schema is checked; a query that
 * fails is reported to the tile, as for a saved widget.
 */
export async function runPreviewQuery(
  deps: Pick<Deps, "state" | "cache">,
  input: WidgetDefinitionInput,
  request: WidgetDataRequest,
) {
  return runDefinitionQuery(deps, parseDefinition(input), request, "preview");
}

async function runDefinitionQuery(
  deps: Pick<Deps, "state" | "cache">,
  definition: WidgetDefinition,
  request: WidgetDataRequest,
  label: string,
) {
  const declared = definition.query.params ?? {};
  for (const name of Object.keys(request.params ?? {})) {
    if (!(name in declared)) {
      throw new ValidationError(`Widget "${definition.title}" has no parameter $${name}`);
    }
  }
  const { bucket, bucketChoices } = definition;
  if (request.bucket !== undefined && !(bucketChoices ?? []).includes(request.bucket)) {
    throw new ValidationError(`Widget "${definition.title}" offers no bucket "${request.bucket}"`);
  }
  const window = request.window ? windowFromChoice(request.window) : definition.window;
  const range = resolveWindow({ from: request.from, to: request.to }, window);
  const params = {
    ...declared,
    ...request.params,
    from: range.from,
    to: range.to,
    ...(bucket ? { bucket: request.bucket ?? bucket } : {}),
    currency: (await deps.state.getSettings()).mainCurrency,
  };
  const started = performance.now();
  const result = await deps.cache.query(definition.query.sql, params);
  log.info({
    event: "widget.query",
    widget: label,
    rows: result.rows.length,
    ms: Math.round(performance.now() - started),
  });
  return { ...result, params, revision: await deps.cache.revision() };
}
