// The one runner of the check pipeline (ADR 0027). The checks are in
// server/src/domain/checks/; this file feeds them: it parses, runs the query and
// one drill-down level, draws the widget, and lays a change over its section.
// Three conditions use it: the widget editor's save, the assistant's proposals,
// and saving an assistant's draft. createChecks() builds it once over its ports
// (ADR 0028). Reading stored widgets, the preview and the
// presets parse with the schema only, so a new check never makes a stored widget
// unreadable (trace 21).
import { isDeepStrictEqual } from "node:util";
import {
  type Condition,
  type Finding,
  rejects,
  runChecks,
  under,
  warns,
} from "../domain/checks/check.ts";
import { DRAFT_CHECKS, type DraftSubject } from "../domain/checks/draft.ts";
import { DRAW_CHECKS, type DrawFacts, type DrawLocation } from "../domain/checks/draw.ts";
import {
  DEFINITION_CHECKS,
  DRILL_CHECKS,
  drillValue,
  INPUT_CHECKS,
  type QueryOutcome,
  ROWS_CHECKS,
} from "../domain/checks/widget.ts";
import {
  type Draft,
  mergeProposal,
  overlay,
  type Proposal,
  type StoredWidget,
} from "../domain/draft.ts";
import { ProposalSchema } from "../domain/draft-schema.ts";
import { type FieldError, ValidationError } from "../domain/errors.ts";
import { addMonths } from "../domain/period.ts";
import {
  type Grid,
  type Widget,
  type WidgetDefinition,
  WidgetDefinitionSchema,
} from "../domain/widget.ts";
import type { Deps } from "../ports/deps.ts";
import { buildOption } from "../view/build-option.ts";
import { createReference } from "./reference.ts";

type Row = Record<string, unknown>;

/** At most this many extra draws to find the key behind a draw that threw. */
const LOCATE_DRAWS = 40;

/**
 * The range and currency a query is checked with: the last year of the journal, so
 * the check sees rows even when the journal ends before today, or the dashboard's
 * range for the rows shown to the assistant (ADR 0022). Read once per check run.
 */
export interface SampleBase {
  from: string;
  to: string;
  currency: string;
}

/** A widget's sample parameters: the base, its bucket and its own defaults. */
export function sampleParams(base: SampleBase, definition: WidgetDefinition) {
  return {
    ...base,
    ...(definition.bucket ? { bucket: definition.bucket } : {}),
    ...definition.query.params,
  };
}

/** The tile's size in pixels, as the dashboard's grid lays it out (70 px rows). */
function tileSize(grid: Pick<Grid, "w" | "h">) {
  return { width: grid.w * 110 + (grid.w - 1) * 10, height: grid.h * 70 + (grid.h - 1) * 10 - 28 };
}

const DEFAULT_GRID = { w: 6, h: 4 };

export interface WidgetReport {
  /** Null when the schema rejected it. */
  definition: WidgetDefinition | null;
  findings: Finding[];
}

/** Variables set by a widget's clicks. */
const setsOf = (definition: unknown) =>
  Object.keys((definition as Partial<WidgetDefinition> | null)?.interactions?.select?.set ?? {});
/** Variables a widget follows. */
const followsOf = (definition: WidgetDefinition) =>
  [definition.follows?.range, ...(definition.follows?.values ?? [])].filter(
    (name): name is string => name !== undefined,
  );

/** Variables set on the dashboard once the section looks like `items`. */
function settersAfter(
  dashboard: readonly Widget[],
  sectionId: string,
  items: DraftSubject["items"],
) {
  return new Set([
    ...dashboard.filter((w) => w.sectionId !== sectionId).flatMap((w) => setsOf(w.definition)),
    ...items.filter((i) => i.mark !== "removed").flatMap((i) => setsOf(i.definition)),
  ]);
}

const toError = (findings: readonly Finding[]): FieldError[] =>
  findings.map(({ path, message, check }) => ({ path, message, check }));

/**
 * Draft entries must name widgets of the section; the browser could send anything,
 * and a widget may have been deleted since the draft was made.
 */
export function draftTargets(stored: readonly StoredWidget[], draft: Draft): FieldError[] {
  return draft.flatMap((change, i) =>
    change.op !== "add" && !stored.some((w) => w.id === change.widgetId)
      ? [{ path: `draft.${i}.widgetId`, message: `no widget "${change.widgetId}" in this section` }]
      : [],
  );
}

/**
 * A replace that matches the saved widget is no change; it drops out of the draft
 * instead of showing as "changed" (ADR 0023).
 */
function withoutNoOps(stored: readonly StoredWidget[], draft: Draft): Draft {
  // JSON drops keys whose value is undefined, which parsing may add.
  const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;
  return draft.filter((c) => {
    if (c.op !== "replace") return true;
    const saved = stored.find((w) => w.id === c.widgetId);
    const parsed = WidgetDefinitionSchema.safeParse(c.definition);
    return !(
      saved &&
      parsed.success &&
      isDeepStrictEqual(plain(parsed.data), plain(saved.definition)) &&
      isDeepStrictEqual(plain(c.grid), plain(saved.grid))
    );
  });
}

export interface ProposalReport {
  /** The proposal and the draft it makes; null when anything rejected it. */
  accepted: { proposal: Proposal; draft: Draft } | null;
  findings: Finding[];
}

/** The check runner over its ports (ADR 0028). */
export function createChecks(deps: Pick<Deps, "state" | "clock" | "cache" | "draw" | "docs">) {
  const { state, clock, cache, draw } = deps;
  const reference = createReference(deps);

  /** The journal's last year, or `range`, in the main currency. */
  async function sampleBase(range?: { from: string; to: string }): Promise<SampleBase> {
    const span = await cache.span();
    const to = range?.to ?? span?.to ?? clock.today();
    const yearBefore = addMonths(to, -12);
    const from = range?.from ?? (span && span.from > yearBefore ? span.from : yearBefore);
    return { from, to, currency: (await state.getSettings()).mainCurrency };
  }

  function drawFacts(
    definition: WidgetDefinition,
    rows: Row[],
    params: Record<string, string | number>,
    grid: Pick<Grid, "w" | "h">,
  ): DrawFacts {
    // A repeated widget (ADR 0018) is drawn once, for its first value.
    const repeat = definition.view.repeat?.column;
    const first = repeat ? rows[0]?.[repeat] : undefined;
    const own = repeat ? rows.filter((r) => r[repeat] === first) : rows;
    // Caught: translates — buildOption throws on a view it cannot build (an unknown
    // formatter); that is a failure to draw like any other.
    try {
      const option = buildOption(definition, {
        rows: own,
        params,
        currency: String(params.currency),
        repeat: first === undefined ? undefined : String(first),
      });
      return draw.draw(option, tileSize(grid));
    } catch (error) {
      const threw = error instanceof Error ? error.message : String(error);
      return { threw, threwIn: null, errors: [], warnings: [], shapes: 0, series: [] };
    }
  }

  /**
   * Where a draw that threw went wrong (ADR 0029): the widget is drawn again without
   * one key of `view.echarts` at a time, two levels deep and deepest first, until it
   * draws every series it had. That key is the one to fix. A required key that is
   * missing or wrong is not found this way (without it the draw throws too), so the
   * part ECharts threw in, and what the reference says about it, is reported as well.
   */
  function locate(
    definition: WidgetDefinition,
    rows: Row[],
    params: Record<string, string | number>,
    grid: Pick<Grid, "w" | "h">,
    facts: DrawFacts,
  ): DrawLocation {
    const echarts = definition.view.echarts;
    const seriesCount = [echarts.series ?? []].flat().length;
    // Removing a series or every series also stops a throw; that is not a fix.
    const drawsAll = (again: DrawFacts) =>
      definition.view.seriesFor
        ? again.series.length > 0
        : seriesCount > 0
          ? again.series.length === seriesCount
          : again.shapes > 0;
    const paths: (string | number)[][] = [];
    for (const [key, value] of Object.entries(echarts)) {
      const items = Array.isArray(value)
        ? value.map((v, i) => [[key, i], v] as const)
        : [[[key], value] as const];
      for (const [at, item] of items) {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          for (const sub of Object.keys(item)) paths.push([...at, sub]);
        }
      }
    }
    for (const key of Object.keys(echarts)) if (key !== "series") paths.push([key]);
    for (const path of paths.slice(0, LOCATE_DRAWS)) {
      const without = structuredClone(definition);
      const parent = path
        .slice(0, -1)
        .reduce<unknown>(
          (node, k) => (node as Record<string | number, unknown>)[k],
          without.view.echarts,
        ) as Record<string | number, unknown>;
      delete parent[path.at(-1) as string | number];
      const again = drawFacts(without, rows, params, grid);
      if (!again.threw && drawsAll(again)) {
        return {
          path: path.join("."),
          part: facts.threwIn,
          reference: reference.explain(echarts, { path }),
        };
      }
    }
    return {
      path: null,
      part: facts.threwIn,
      reference: facts.threwIn ? reference.explain(echarts, { part: facts.threwIn }) : "",
    };
  }

  /**
   * The widget stages in order: input, definition, rows, drill, draw. A stage runs
   * only when nothing in the one before rejected the widget, since it needs what that
   * stage produced; every check of a stage runs, so all its problems come at once.
   */
  async function widget(
    input: unknown,
    options: { condition: Condition; base: SampleBase; grid?: Pick<Grid, "w" | "h"> | undefined },
  ): Promise<WidgetReport> {
    const { condition, base, grid = DEFAULT_GRID } = options;
    const findings = runChecks(INPUT_CHECKS, { input }, condition);
    if (rejects(findings).length > 0) return { definition: null, findings };

    const parsed = WidgetDefinitionSchema.safeParse(input);
    if (!parsed.success) {
      const schema = parsed.error.issues.map(
        (i): Finding => ({
          path: i.path.join("."),
          message: i.message,
          check: "definition.schema",
          severity: "reject",
        }),
      );
      return { definition: null, findings: [...findings, ...schema] };
    }
    const definition = parsed.data;
    const done = (more: Finding[]) => {
      findings.push(...more);
      return rejects(more).length > 0;
    };
    if (done(runChecks(DEFINITION_CHECKS, { definition }, condition))) {
      return { definition, findings };
    }

    const params = sampleParams(base, definition);
    const result: QueryOutcome = await cache.describe(definition.query.sql, params);
    if (done(runChecks(ROWS_CHECKS, { definition, result }, condition)) || "error" in result) {
      return { definition, findings };
    }

    const value = drillValue(definition, result.rows);
    const drilldown = definition.interactions?.drilldown;
    if (value !== null && drilldown) {
      const next = await cache.describe(definition.query.sql, {
        ...params,
        [drilldown.param]: value,
      });
      if (done(runChecks(DRILL_CHECKS, { definition, value, next }, condition))) {
        return { definition, findings };
      }
    }

    const facts = drawFacts(definition, result.rows, params, grid);
    const location = facts.threw ? locate(definition, result.rows, params, grid, facts) : undefined;
    done(runChecks(DRAW_CHECKS, { definition, facts, location }, condition));
    return { definition, findings };
  }

  /**
   * UC4: the widget editor saves a widget. It is checked like a one-change draft of
   * its section. Rejections fail the save with Validation; warnings come back with
   * the saved widget.
   */
  async function editorSave(change: {
    id: string | null;
    sectionId: string;
    definition: unknown;
    grid: Grid;
  }): Promise<{ definition: WidgetDefinition; warnings: string[] }> {
    const report = await widget(change.definition, {
      condition: "editor",
      base: await sampleBase(),
      grid: change.grid,
    });
    const failed = rejects(report.findings);
    if (failed.length > 0 || !report.definition) {
      throw new ValidationError("The widget does not pass the checks", toError(failed));
    }
    const dashboard = await state.listWidgets();
    const stored = dashboard.filter((w) => w.sectionId === change.sectionId && w.id !== change.id);
    const id = change.id ?? "new";
    const items = [
      ...overlay(stored, []),
      { id, definition: report.definition, grid: change.grid, mark: "added" as const },
    ];
    const draft = runChecks(
      DRAFT_CHECKS,
      {
        items,
        touched: new Map([[id, ""]]),
        replaced: [],
        unknown: [],
        setters: settersAfter(dashboard, change.sectionId, items),
        followed: [{ path: "", names: followsOf(report.definition) }],
      },
      "editor",
    );
    if (rejects(draft).length > 0) {
      throw new ValidationError("The widget does not pass the checks", toError(rejects(draft)));
    }
    return {
      definition: report.definition,
      warnings: warns([...report.findings, ...draft]).map((f) => f.message),
    };
  }

  /**
   * UC8: one call of propose_changes. Every added or replaced widget goes through the
   * widget stages, the proposal is merged into the draft, and the section as the
   * draft would leave it goes through the draft stage. All of it runs, so the model
   * hears every problem in one reply (ADR 0027).
   */
  async function proposal(
    context: {
      sectionId: string;
      stored: readonly StoredWidget[];
      dashboard: readonly Widget[];
      draft: Draft;
    },
    args: unknown,
  ): Promise<ProposalReport> {
    const shape = ProposalSchema.safeParse(args);
    if (!shape.success) {
      return {
        accepted: null,
        findings: shape.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
          check: "input.proposal-shape",
          severity: "reject",
        })),
      };
    }
    const proposed = shape.data;
    const { stored, draft } = context;
    const before = overlay(stored, draft);
    const base = await sampleBase();
    const reports = await Promise.all(
      proposed.changes.map((change) => {
        if (change.op !== "add" && change.op !== "replace") return null;
        const current =
          change.op === "replace" ? before.find((i) => i.id === change.widgetId) : null;
        return widget(change.definition, {
          condition: "proposal",
          base,
          grid: change.grid ?? current?.grid,
        });
      }),
    );
    const findings = reports.flatMap((report, i) =>
      report ? under(`changes.${i}.definition`, report.findings) : [],
    );

    const merged = mergeProposal(stored, draft, proposed.changes);
    const next = "draft" in merged ? withoutNoOps(stored, merged.draft) : null;
    const items = overlay(stored, next ?? draft);
    // Which tile each change placed: added ones get the next draft-N ids, in order.
    const earlier = new Set(draft.flatMap((c) => (c.op === "add" ? [c.id] : [])));
    const newIds = (next ?? []).flatMap((c) =>
      c.op === "add" && !earlier.has(c.id) ? [c.id] : [],
    );
    let added = 0;
    const touched = new Map<string, string>();
    proposed.changes.forEach((change, i) => {
      if (change.op === "add") {
        const id = newIds[added++];
        if (id) touched.set(id, `changes.${i}`);
      } else if (change.op !== "remove") {
        touched.set(change.widgetId, `changes.${i}`);
      }
    });
    const previous = (id: string): unknown => before.find((i) => i.id === id)?.definition;
    const subject: DraftSubject = {
      items: next ? items : [],
      touched: next ? touched : new Map(),
      replaced: proposed.changes.flatMap((change, i) => {
        const definition = reports[i]?.definition;
        return change.op === "replace" && definition
          ? [{ path: `changes.${i}`, before: previous(change.widgetId), after: definition }]
          : [];
      }),
      unknown: "errors" in merged ? merged.errors : [],
      setters: settersAfter(context.dashboard, context.sectionId, items),
      followed: reports.flatMap((report, i) =>
        report?.definition
          ? [{ path: `changes.${i}.definition`, names: followsOf(report.definition) }]
          : [],
      ),
    };
    findings.push(...runChecks(DRAFT_CHECKS, subject, "proposal"));
    return {
      accepted: rejects(findings).length === 0 && next ? { proposal: proposed, draft: next } : null,
      findings,
    };
  }

  /**
   * Saving a draft: every change it adds or replaces is checked again, as it was
   * previewed. Throws Validation on any rejection; returns the parsed definitions by
   * the change's index.
   */
  async function draftSave(
    stored: readonly StoredWidget[],
    draft: Draft,
  ): Promise<Map<number, WidgetDefinition>> {
    const draftStage = runChecks(
      DRAFT_CHECKS,
      {
        items: [],
        touched: new Map(),
        replaced: [],
        unknown: draftTargets(stored, draft),
        setters: new Set<string>(),
        followed: [],
      },
      "save",
    );
    if (rejects(draftStage).length > 0) {
      throw new ValidationError("The draft names unknown widgets", toError(rejects(draftStage)));
    }
    const definitions = new Map<number, WidgetDefinition>();
    const findings: Finding[] = [];
    const base = await sampleBase();
    for (const [i, change] of draft.entries()) {
      if (change.op === "remove") continue;
      const report = await widget(change.definition, {
        condition: "save",
        base,
        grid: change.grid,
      });
      findings.push(...under(`draft.${i}.definition`, report.findings));
      if (report.definition) definitions.set(i, report.definition);
    }
    if (rejects(findings).length > 0) {
      throw new ValidationError("The draft does not pass the checks", toError(rejects(findings)));
    }
    return definitions;
  }

  return { sampleBase, widget, editorSave, proposal, draftSave };
}
export type Checks = ReturnType<typeof createChecks>;
