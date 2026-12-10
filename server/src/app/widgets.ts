import { ValidationError } from "../domain/errors.ts";
import {
  type Bucket,
  resolveWindow,
  type WindowChoice,
  windowFromChoice,
} from "../domain/period.ts";
import {
  type Grid,
  type Widget,
  type WidgetDefinition,
  WidgetDefinitionSchema,
  type WidgetOrigin,
} from "../domain/widget.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import { PRESET_SECTIONS, PRESETS } from "../presets/widgets.ts";
import { checkEditorSave } from "./checks.ts";
import { createSections } from "./sections.ts";

export interface WidgetDataRequest {
  from: string;
  to: string;
  /** The tile's bucket choice; only for widgets that declare bucketChoices. */
  bucket?: Bucket | undefined;
  window?: WindowChoice | undefined;
  params?: Record<string, string | number> | undefined;
}

function parseDefinition(input: unknown): WidgetDefinition {
  const parsed = WidgetDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      "The widget definition is invalid",
      parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return parsed.data;
}

export const listWidgets = (deps: Pick<Deps, "state">) => deps.state.listWidgets();

/** UC4. The definition arrives as sent; the check pipeline (ADR 0027) parses it. */
export async function createWidget(
  deps: Pick<Deps, "state" | "clock" | "cache" | "draw">,
  input: {
    sectionId: string;
    definition: unknown;
    grid: Grid;
    origin?: WidgetOrigin | undefined;
  },
): Promise<Widget & { warnings: string[] }> {
  await createSections(deps).check(input.sectionId);
  const { definition, warnings: notes } = await checkEditorSave(deps, { id: null, ...input });
  const widget = await deps.state.insertWidget({
    sectionId: input.sectionId,
    definition,
    grid: input.grid,
    origin: input.origin ?? "user",
  });
  return { ...widget, warnings: notes };
}

export async function updateWidget(
  deps: Pick<Deps, "state" | "clock" | "cache" | "draw">,
  id: string,
  input: { sectionId: string; definition: unknown; grid: Grid; version: number },
): Promise<Widget & { warnings: string[] }> {
  await deps.state.getWidget(id);
  await createSections(deps).check(input.sectionId);
  const { definition, warnings: notes } = await checkEditorSave(deps, { id, ...input });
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
  input: unknown,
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
