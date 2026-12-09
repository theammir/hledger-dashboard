// The assistant's draft (ADR 0020): changes to one section that the browser
// keeps and previews until the user saves or drops them. Pure, so the server
// and the web app lay a draft over a section the same way (package export
// "./draft").
import type { FieldError } from "./errors.ts";
import type { Grid } from "./widget.ts";

// The zod schemas for these types are in draft-schema.ts, so the web app can use
// this file without bundling zod.

type Json = Record<string, unknown>;

/** One drafted change. Replace and remove carry the version they were based on. */
export type DraftChange =
  | { op: "add"; id: string; definition: Json; grid: Grid }
  | { op: "replace"; widgetId: string; baseVersion: number; definition: Json; grid: Grid }
  | { op: "remove"; widgetId: string; baseVersion: number };
export type Draft = DraftChange[];

/**
 * One change the model proposes; ids name saved widgets or the draft's own `draft-N`.
 * A move changes only the grid, so a resize does not resend the definition (ADR 0024).
 */
export type ProposedChange =
  | { op: "add"; definition: Json; grid?: Grid | undefined }
  | { op: "replace"; widgetId: string; definition: Json; grid?: Grid | undefined }
  | { op: "move"; widgetId: string; grid: Grid }
  | { op: "remove"; widgetId: string };
export interface Proposal {
  summary: string;
  changes: ProposedChange[];
}

/** What one turn did to a widget, for the turn history (ADR 0023). */
export interface TurnChange {
  id: string;
  title: string;
  /** "put back": the draft no longer changes this saved widget. */
  op: "added" | "changed" | "removed" | "put back";
}

/**
 * One earlier prompt of a draft and what came of it. The browser keeps the turns
 * with the draft and sends them with each prompt, so a refinement can refer to
 * earlier ones (ADR 0023).
 */
export interface AssistTurn {
  prompt: string;
  /** The model's summary, or its text answer. */
  reply: string;
  changes: TurnChange[];
}

export interface StoredWidget {
  id: string;
  definition: unknown;
  grid: Grid;
  version: number;
}

export type DraftMark = "added" | "replaced" | "removed";

/** A widget as the preview shows it. */
export interface DraftItem {
  id: string;
  definition: unknown;
  grid: Grid;
  /** Null for a widget the draft does not touch. */
  mark: DraftMark | null;
}

/** The section's widgets with the draft laid over them: saved ones in order, then added ones. */
export function overlay(stored: readonly StoredWidget[], draft: Draft): DraftItem[] {
  const byId = new Map(draft.flatMap((c) => (c.op === "add" ? [] : [[c.widgetId, c] as const])));
  const items: DraftItem[] = stored.map((w) => {
    const change = byId.get(w.id);
    if (change?.op === "replace") {
      return { id: w.id, definition: change.definition, grid: change.grid, mark: "replaced" };
    }
    if (change?.op === "remove") {
      return { id: w.id, definition: w.definition, grid: w.grid, mark: "removed" };
    }
    return { id: w.id, definition: w.definition, grid: w.grid, mark: null };
  });
  for (const change of draft) {
    if (change.op === "add") {
      items.push({
        id: change.id,
        definition: change.definition,
        grid: change.grid,
        mark: "added",
      });
    }
  }
  return items;
}

const entryId = (c: DraftChange) => (c.op === "add" ? c.id : c.widgetId);
const titleOf = (definition: unknown) =>
  String((definition as { title?: unknown } | null)?.title ?? "");

/** The widgets one turn touched: entries it added, altered or dropped from the draft. */
export function turnChanges(
  stored: readonly StoredWidget[],
  before: Draft,
  after: Draft,
): TurnChange[] {
  const savedTitle = (id: string) => titleOf(stored.find((w) => w.id === id)?.definition);
  const same = (a: DraftChange, b: DraftChange) => JSON.stringify(a) === JSON.stringify(b);
  const touched = after.flatMap((c): TurnChange[] => {
    const earlier = before.find((b) => entryId(b) === entryId(c));
    if (earlier && same(earlier, c)) return [];
    if (c.op === "remove")
      return [{ id: c.widgetId, title: savedTitle(c.widgetId), op: "removed" }];
    const op = c.op === "add" && !earlier ? "added" : "changed";
    return [{ id: entryId(c), title: titleOf(c.definition), op }];
  });
  const dropped = before.flatMap((b): TurnChange[] => {
    if (after.some((c) => entryId(c) === entryId(b))) return [];
    return b.op === "add"
      ? [{ id: b.id, title: titleOf(b.definition), op: "removed" }]
      : [{ id: b.widgetId, title: savedTitle(b.widgetId), op: "put back" }];
  });
  return [...touched, ...dropped];
}

/** The first free row under the tiles the preview keeps. */
export function bottomRow(items: readonly DraftItem[]): number {
  return Math.max(0, ...items.filter((i) => i.mark !== "removed").map((i) => i.grid.y + i.grid.h));
}

/** Edits (insert, delete, substitute) between two strings. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        (row[j] ?? 0) + 1,
        (next[j - 1] ?? 0) + 1,
        (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/**
 * "no widget X", with the id it most likely meant. Widget ids are UUIDv7s that
 * share most of their digits, and a model copying one can get a digit wrong and
 * keep sending it; naming the near miss ends that.
 */
// FEEDBACK(task2): the model sent "…de3b5e5d887d" for "…de3b3e5d887d" five times.
// See tasks/task2/ai/34-feedback-mistyped-widget-id.md
export function unknownWidget(
  id: string,
  known: readonly { id: string; definition: unknown }[],
  where = "",
): string {
  const near = known
    .map((w) => ({ w, d: distance(id, w.id) }))
    .filter(({ d }) => d <= 3)
    .sort((a, b) => a.d - b.d)[0]?.w;
  const hint = near ? `; did you mean ${near.id} "${titleOf(near.definition)}"?` : "";
  return `no widget "${id}"${where}${hint}`;
}

/**
 * Folds a proposal into the draft. A change to a drafted widget updates its
 * entry; removing an added one drops it. Unknown ids are reported per change.
 */
export function mergeProposal(
  stored: readonly StoredWidget[],
  draft: Draft,
  changes: readonly ProposedChange[],
): { draft: Draft } | { errors: FieldError[] } {
  let next: Draft = [...draft];
  const errors: FieldError[] = [];
  let counter = Math.max(
    0,
    ...draft.flatMap((c) => (c.op === "add" ? [Number(c.id.slice("draft-".length))] : [])),
  );
  changes.forEach((change, i) => {
    if (change.op === "add") {
      counter += 1;
      const grid = change.grid ?? { x: 0, y: bottomRow(overlay(stored, next)), w: 6, h: 4 };
      next.push({ op: "add", id: `draft-${counter}`, definition: change.definition, grid });
      return;
    }
    const added = next.find((c) => c.op === "add" && c.id === change.widgetId);
    if (added?.op === "add") {
      next =
        change.op === "remove"
          ? next.filter((c) => c !== added)
          : next.map((c) =>
              c === added
                ? change.op === "move"
                  ? { ...added, grid: change.grid }
                  : { ...added, definition: change.definition, grid: change.grid ?? added.grid }
                : c,
            );
      return;
    }
    const saved = stored.find((w) => w.id === change.widgetId);
    if (!saved) {
      const known = [...stored, ...next.flatMap((c) => (c.op === "add" ? [c] : []))];
      errors.push({
        path: `changes.${i}.widgetId`,
        message: unknownWidget(change.widgetId, known, " in this section"),
      });
      return;
    }
    const earlier = next.find((c) => c.op !== "add" && c.widgetId === saved.id);
    const rest = next.filter((c) => c !== earlier);
    const baseVersion = earlier && earlier.op !== "add" ? earlier.baseVersion : saved.version;
    if (change.op === "remove") {
      next = [...rest, { op: "remove", widgetId: saved.id, baseVersion }];
      return;
    }
    // A move keeps the definition the draft shows; moving a removed widget brings it back.
    const current =
      earlier?.op === "replace"
        ? earlier
        : { definition: saved.definition as Json, grid: saved.grid };
    next = [
      ...rest,
      change.op === "move"
        ? {
            op: "replace",
            widgetId: saved.id,
            baseVersion,
            definition: current.definition,
            grid: change.grid,
          }
        : {
            op: "replace",
            widgetId: saved.id,
            baseVersion,
            definition: change.definition,
            grid: change.grid ?? current.grid,
          },
    ];
  });
  return errors.length > 0 ? { errors } : { draft: next };
}

const overlap = (a: Grid, b: Grid) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Tiles the draft keeps that overlap one of the `touched` ids (ADR 0024). Only pairs
 * with a touched tile count, so an overlap the user saved does not block a change
 * elsewhere. A repeated widget counts as one tile at its stored grid.
 */
export function overlaps(
  items: readonly DraftItem[],
  touched: ReadonlySet<string>,
): Array<{ id: string; other: DraftItem }> {
  const kept = items.filter((i) => i.mark !== "removed");
  return kept.flatMap((item, i) =>
    kept
      .slice(i + 1)
      .filter(
        (other) =>
          (touched.has(item.id) || touched.has(other.id)) && overlap(item.grid, other.grid),
      )
      .map((other) =>
        touched.has(item.id) ? { id: item.id, other } : { id: other.id, other: item },
      ),
  );
}
