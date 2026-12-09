import { type FieldError, ValidationError } from "../domain/errors.ts";
import {
  type Bucket,
  resolveWindow,
  type WindowChoice,
  windowFromChoice,
} from "../domain/period.ts";
import {
  type Grid,
  referencedColumns,
  viewProblems,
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

/** Values for a dry run of the SQL: today's month and the main currency. */
export async function sampleParams(
  deps: Pick<Deps, "state" | "clock">,
  definition: WidgetDefinition,
) {
  const today = deps.clock.today();
  return {
    from: `${today.slice(0, 7)}-01`,
    to: today,
    currency: (await deps.state.getSettings()).mainCurrency,
    ...(definition.bucket ? { bucket: definition.bucket } : {}),
    ...definition.query.params,
  };
}

/** Schema, then a dry run whose column names must cover every column the definition reads. */
export async function checked(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  input: WidgetDefinitionInput,
) {
  const definition = parseDefinition(input);
  const unfillable = viewProblems(definition);
  if (unfillable.length > 0) {
    throw new ValidationError(
      "The view has formatters or templates the dashboard cannot fill",
      unfillable,
    );
  }
  const columns = await deps.cache.validate(
    definition.query.sql,
    await sampleParams(deps, definition),
  );
  const missing = referencedColumns(definition).filter((c) => !columns.includes(c));
  if (missing.length > 0) {
    throw new ValidationError(
      "The widget reads columns its query does not return",
      missing.map((c) => ({ path: "query.sql", message: `no column "${c}" in the result` })),
    );
  }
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
  const unfillable = viewProblems(parsed.data);
  if (unfillable.length > 0) return unfillable;
  const described = await deps.cache.describe(
    parsed.data.query.sql,
    await sampleParams(deps, parsed.data),
  );
  if ("error" in described) return [{ path: "query.sql", message: described.error }];
  return referencedColumns(parsed.data)
    .filter((c) => !described.columns.includes(c))
    .map((c) => ({ path: "query.sql", message: `no column "${c}" in the result` }));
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
