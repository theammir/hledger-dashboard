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

/** One change the model proposes; ids name saved widgets or the draft's own `draft-N`. */
export type ProposedChange =
  | { op: "add"; definition: Json; grid?: Grid | undefined }
  | { op: "replace"; widgetId: string; definition: Json; grid?: Grid | undefined }
  | { op: "remove"; widgetId: string };
export interface Proposal {
  summary: string;
  changes: ProposedChange[];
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

/** The first free row under the tiles the preview keeps. */
export function bottomRow(items: readonly DraftItem[]): number {
  return Math.max(0, ...items.filter((i) => i.mark !== "removed").map((i) => i.grid.y + i.grid.h));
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
                ? { ...added, definition: change.definition, grid: change.grid ?? added.grid }
                : c,
            );
      return;
    }
    const saved = stored.find((w) => w.id === change.widgetId);
    if (!saved) {
      errors.push({
        path: `changes.${i}.widgetId`,
        message: `no widget "${change.widgetId}" in this section`,
      });
      return;
    }
    const earlier = next.find((c) => c.op !== "add" && c.widgetId === saved.id);
    const rest = next.filter((c) => c !== earlier);
    const baseVersion = earlier && earlier.op !== "add" ? earlier.baseVersion : saved.version;
    next =
      change.op === "remove"
        ? [...rest, { op: "remove", widgetId: saved.id, baseVersion }]
        : [
            ...rest,
            {
              op: "replace",
              widgetId: saved.id,
              baseVersion,
              definition: change.definition,
              grid: change.grid ?? (earlier?.op === "replace" ? earlier.grid : saved.grid),
            },
          ];
  });
  return errors.length > 0 ? { errors } : { draft: next };
}
