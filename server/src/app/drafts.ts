// UC8: saving an assistant's draft (ADR 0020, 0023). The draft was built and
// previewed in the browser; saving checks it again and writes it, so it does not
// need the model and works whether the assistant is on or not.
import type { Draft, StoredWidget } from "../domain/draft.ts";
import { ConflictError, ValidationError } from "../domain/errors.ts";
import type { Widget } from "../domain/widget.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import { type Checks, draftTargets } from "./checks.ts";
import type { Sections } from "./sections.ts";

export const inSection = (widgets: Widget[], sectionId: string): StoredWidget[] =>
  widgets.filter((w) => w.sectionId === sectionId);

/** The draft the browser sent must name widgets of this section. */
export function checkDraftTargets(stored: readonly StoredWidget[], draft: Draft) {
  const errors = draftTargets(stored, draft);
  if (errors.length > 0) throw new ValidationError("The draft names unknown widgets", errors);
}

export function createDrafts(deps: Pick<Deps, "state"> & { checks: Checks; sections: Sections }) {
  const { state, checks, sections } = deps;

  /**
   * Saves a draft as it was previewed: every change is checked first, and a widget
   * changed since the draft was based on it fails the whole save with Conflict.
   */
  async function save(
    sectionId: string,
    draft: Draft,
  ): Promise<{ added: string[]; replaced: string[]; removed: string[] }> {
    if (draft.length === 0) throw new ValidationError("The draft has no changes");
    await sections.check(sectionId);
    const stored = inSection(await state.listWidgets(), sectionId);
    checkDraftTargets(stored, draft);
    for (const change of draft) {
      if (change.op === "add") continue;
      const current = stored.find((w) => w.id === change.widgetId);
      if (current?.version !== change.baseVersion) {
        throw new ConflictError(
          `Widget ${change.widgetId} changed since the draft was made; drop the draft and ask again`,
        );
      }
    }
    const definitions = await checks.draftSave(stored, draft);
    const planned = draft.map((change, i) => ({ change, definition: definitions.get(i) ?? null }));
    const result = { added: [] as string[], replaced: [] as string[], removed: [] as string[] };
    for (const { change, definition } of planned) {
      if (change.op === "add" && definition) {
        const widget = await state.insertWidget({
          sectionId,
          definition,
          grid: change.grid,
          origin: "llm",
        });
        result.added.push(widget.id);
      } else if (change.op === "replace" && definition) {
        await state.updateWidget(
          change.widgetId,
          { sectionId, definition, grid: change.grid },
          change.baseVersion,
        );
        result.replaced.push(change.widgetId);
      } else if (change.op === "remove") {
        await state.deleteWidget(change.widgetId, change.baseVersion);
        result.removed.push(change.widgetId);
      }
    }
    log.info({ event: "assist.saved", ...result });
    return result;
  }

  return { save };
}
export type Drafts = ReturnType<typeof createDrafts>;
