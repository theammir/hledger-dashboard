import { ValidationError } from "../domain/errors.ts";
import {
  type Interval,
  resolveWindow,
  type WindowChoice,
  windowFromChoice,
} from "../domain/period.ts";
import {
  type Grid,
  type Widget,
  type WidgetDefinition,
  type WidgetDefinitionInput,
  WidgetDefinitionSchema,
  type WidgetOrigin,
} from "../domain/widget.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import { PRESETS } from "../presets/widgets.ts";

export interface WidgetDataRequest {
  from: string;
  to: string;
  interval: Interval;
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
async function sampleParams(deps: Pick<Deps, "state" | "clock">, definition: WidgetDefinition) {
  const today = deps.clock.today();
  return {
    from: `${today.slice(0, 7)}-01`,
    to: today,
    interval: "month",
    currency: (await deps.state.getSettings()).mainCurrency,
    ...definition.query.params,
  };
}

async function checked(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  input: WidgetDefinitionInput,
) {
  const definition = parseDefinition(input);
  await deps.cache.validate(definition.query.sql, await sampleParams(deps, definition));
  return definition;
}

export const listWidgets = (deps: Pick<Deps, "state">) => deps.state.listWidgets();

export async function createWidget(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  input: { definition: WidgetDefinitionInput; grid: Grid; origin?: WidgetOrigin | undefined },
): Promise<Widget> {
  const definition = await checked(deps, input.definition);
  return deps.state.insertWidget({ definition, grid: input.grid, origin: input.origin ?? "user" });
}

export async function updateWidget(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  id: string,
  input: { definition: WidgetDefinitionInput; grid: Grid; version: number },
): Promise<Widget> {
  await deps.state.getWidget(id);
  const definition = await checked(deps, input.definition);
  return deps.state.updateWidget(id, { definition, grid: input.grid }, input.version);
}

export const deleteWidget = (deps: Pick<Deps, "state">, id: string, version: number) =>
  deps.state.deleteWidget(id, version);

export async function seedPresets(deps: Pick<Deps, "state" | "clock" | "cache">): Promise<number> {
  if ((await deps.state.listWidgets()).length > 0) return 0;
  for (const preset of PRESETS) {
    await deps.state.insertWidget({
      definition: parseDefinition(preset.definition),
      grid: preset.grid,
      origin: "preset",
    });
  }
  return PRESETS.length;
}

/** UC1/UC2: binds the dashboard's parameters, the widget's window and its own parameters. */
export async function runWidgetQuery(
  deps: Pick<Deps, "state" | "cache">,
  id: string,
  request: WidgetDataRequest,
) {
  const widget = await deps.state.getWidget(id);
  const declared = widget.definition.query.params ?? {};
  for (const name of Object.keys(request.params ?? {})) {
    if (!(name in declared)) {
      throw new ValidationError(`Widget "${widget.definition.title}" has no parameter $${name}`);
    }
  }
  const window = request.window ? windowFromChoice(request.window) : widget.definition.window;
  const range = resolveWindow({ from: request.from, to: request.to }, window);
  const params = {
    ...declared,
    ...request.params,
    from: range.from,
    to: range.to,
    interval: request.interval,
    currency: (await deps.state.getSettings()).mainCurrency,
  };
  const started = performance.now();
  const result = await deps.cache.query(widget.definition.query.sql, params);
  log.info({
    event: "widget.query",
    widget: id,
    rows: result.rows.length,
    ms: Math.round(performance.now() - started),
  });
  return { ...result, params, revision: await deps.cache.revision() };
}
