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
import type { Checks } from "./checks.ts";
import type { Sections } from "./sections.ts";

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

/** UC1, UC2 and UC4: the dashboard's widgets, built once over their ports (ADR 0028). */
export function createWidgets(
  deps: Pick<Deps, "state" | "cache"> & { checks: Checks; sections: Sections },
) {
  const { state, cache, checks, sections } = deps;

  /** UC4. The definition arrives as sent; the check pipeline (ADR 0027) parses it. */
  async function create(input: {
    sectionId: string;
    definition: unknown;
    grid: Grid;
    origin?: WidgetOrigin | undefined;
  }): Promise<Widget & { warnings: string[] }> {
    await sections.check(input.sectionId);
    const { definition, warnings } = await checks.editorSave({ id: null, ...input });
    const widget = await state.insertWidget({
      sectionId: input.sectionId,
      definition,
      grid: input.grid,
      origin: input.origin ?? "user",
    });
    return { ...widget, warnings };
  }

  async function update(
    id: string,
    input: { sectionId: string; definition: unknown; grid: Grid; version: number },
  ): Promise<Widget & { warnings: string[] }> {
    await state.getWidget(id);
    await sections.check(input.sectionId);
    const { definition, warnings } = await checks.editorSave({ id, ...input });
    const widget = await state.updateWidget(
      id,
      { sectionId: input.sectionId, definition, grid: input.grid },
      input.version,
    );
    return { ...widget, warnings };
  }

  /** An empty dashboard gets the preset sections and widgets (ADR 0019). */
  async function seedPresets(): Promise<number> {
    const [widgets, existing] = await Promise.all([state.listWidgets(), state.listSections()]);
    if (widgets.length > 0 || existing.length > 0) return 0;
    const ids = new Map<string, string>();
    for (const { key, title, collapsed } of PRESET_SECTIONS) {
      ids.set(key, (await state.insertSection({ title, collapsed })).id);
    }
    for (const preset of PRESETS) {
      await state.insertWidget({
        sectionId: ids.get(preset.section) ?? "",
        definition: parseDefinition(preset.definition),
        grid: preset.grid,
        origin: "preset",
      });
    }
    return PRESETS.length;
  }

  async function runDefinition(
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
      throw new ValidationError(
        `Widget "${definition.title}" offers no bucket "${request.bucket}"`,
      );
    }
    const window = request.window ? windowFromChoice(request.window) : definition.window;
    const range = resolveWindow({ from: request.from, to: request.to }, window);
    const params = {
      ...declared,
      ...request.params,
      from: range.from,
      to: range.to,
      ...(bucket ? { bucket: request.bucket ?? bucket } : {}),
      currency: (await state.getSettings()).mainCurrency,
    };
    const started = performance.now();
    const result = await cache.query(definition.query.sql, params);
    log.info({
      event: "widget.query",
      widget: label,
      rows: result.rows.length,
      ms: Math.round(performance.now() - started),
    });
    return { ...result, params, revision: await cache.revision() };
  }

  /**
   * UC1/UC2: binds the range, the widget's window, its bucket and its own parameters.
   * Dashboard variables are resolved by the client (ADR 0016): a followed range
   * arrives as from/to, followed values as params.
   */
  async function run(id: string, request: WidgetDataRequest) {
    const widget = await state.getWidget(id);
    return runDefinition(widget.definition, request, id);
  }

  /**
   * UC8: the rows of a widget the assistant's draft adds or changes, so the preview
   * works like a saved tile (ADR 0020). Only the schema is checked; a query that
   * fails is reported to the tile, as for a saved widget.
   */
  const preview = (input: unknown, request: WidgetDataRequest) =>
    runDefinition(parseDefinition(input), request, "preview");

  return {
    list: () => state.listWidgets(),
    create,
    update,
    remove: (id: string, version: number) => state.deleteWidget(id, version),
    seedPresets,
    run,
    preview,
  };
}
export type Widgets = ReturnType<typeof createWidgets>;
