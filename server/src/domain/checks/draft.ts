// Checks of a section as a change would leave it (ADR 0027, stage `draft`): the
// assistant's proposals, a saved draft, and a widget saved in the editor, which
// counts as a one-change draft. The runner (server/src/app/checks.ts) lays the
// change over the section and fills in the subject.
import type { DraftItem } from "../draft.ts";
import { overlaps } from "../draft.ts";
import type { FieldError } from "../errors.ts";
import type { Check } from "./check.ts";

export interface DraftSubject {
  /** The section with the change laid over it. */
  items: readonly DraftItem[];
  /** Widgets the change adds, replaces or moves, with the path of that change. */
  touched: ReadonlyMap<string, string>;
  /** Widgets the change replaces: the definition before and after. */
  replaced: ReadonlyArray<{ path: string; before: unknown; after: unknown }>;
  /** Changes that name widgets which do not exist, as the merge reported them. */
  unknown: readonly FieldError[];
  /** Variables some widget on the dashboard sets once the change is saved. */
  setters: ReadonlySet<string>;
  /** Variables each changed widget follows, with the path of its definition. */
  followed: ReadonlyArray<{ path: string; names: readonly string[] }>;
}

// FEEDBACK(task2): the model sent "…de3b5e5d887d" for "…de3b3e5d887d" five times.
// See tasks/task2/ai/34-feedback-mistyped-widget-id.md
const unknownWidget: Check<DraftSubject> = {
  id: "draft.unknown-widget",
  severity: { proposal: "reject", save: "reject" },
  run: ({ unknown }) => [...unknown],
};

/**
 * ADR 0024: a tile the change adds, replaces or moves must not overlap another
 * tile; the page would push one of them down. Overlaps the user saved are left
 * alone, so they do not block a change elsewhere.
 */
// FEEDBACK(task2): the assistant widened the pie onto Cash flow.
// See tasks/task2/ai/26-feedback-pie-legend-and-layout.md
const overlap: Check<DraftSubject> = {
  id: "draft.overlap",
  severity: { proposal: "reject" },
  run: ({ items, touched }) =>
    overlaps(items, new Set(touched.keys())).map(({ id, other }) => {
      const { x, y, w, h } = other.grid;
      const title = (other.definition as { title?: string }).title ?? "";
      return {
        path: `${touched.get(id) ?? ""}.grid`.replace(/^\./, ""),
        message: `overlaps ${other.id} "${title}" at grid ${x},${y} ${w}x${h}; tiles must not overlap: move or resize one of them (op move)`,
      };
    }),
};

/**
 * A model rewriting a widget for one request tends to leave out `follows` or
 * `interactions`, which nothing else would tell it. The user editing a widget
 * means what they remove, so the editor is not told.
 */
// FEEDBACK(task2): a replaced spending pie stopped following the cash-flow focus.
// See tasks/task2/ai/25-label-money-and-focus.md
const droppedKeys: Check<DraftSubject> = {
  id: "draft.dropped-keys",
  severity: { proposal: "warn" },
  run: ({ replaced }) =>
    replaced.flatMap(({ path, before, after }) => {
      const keys = (d: unknown) => (d && typeof d === "object" ? Object.keys(d) : []);
      const kept = new Set(keys(after));
      const dropped = keys(before).filter((key) => !kept.has(key));
      if (dropped.length === 0) return [];
      const them = dropped.length > 1 ? "them" : "it";
      return [
        {
          path,
          message: `the old definition had ${dropped.join(", ")}, which this one leaves out; put ${them} back unless the request asked to remove ${them}`,
        },
      ];
    }),
};

/** Allowed, since the setter may be added later, but worth telling whoever saved it. */
const unsetVariable: Check<DraftSubject> = {
  id: "draft.unset-variable",
  severity: { editor: "warn", proposal: "warn" },
  run: ({ followed, setters }) =>
    followed.flatMap(({ path, names }) =>
      names
        .filter((name) => !setters.has(name))
        .map((name) => ({
          path: path ? `${path}.follows` : "follows",
          message: `No widget sets "${name}" yet; until one does, the default applies.`,
        })),
    ),
};

export const DRAFT_CHECKS: readonly Check<DraftSubject>[] = [
  unknownWidget,
  overlap,
  droppedKeys,
  unsetVariable,
];
