import { NotFoundError } from "../domain/errors.ts";
import { currentProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import type { Files } from "./files.ts";
import type { Ingest } from "./ingest.ts";
import { type Prices, withPendingPrices } from "./prices.ts";

/** UC5: the journal editor, over its ports (ADR 0028). */
export function createJournal(
  deps: Pick<Deps, "ledger" | "repo" | "state" | "events"> & {
    files: Files;
    ingest: Ingest;
    prices: Prices;
  },
) {
  const { ledger, repo, state, events, files, ingest, prices } = deps;

  /** Only files hledger reads are editable; anything else is "not found". */
  async function assertKnown(path: string): Promise<void> {
    if (!(await files.known()).includes(path)) throw new NotFoundError(`No journal file ${path}`);
  }

  async function list() {
    return { revision: await repo.head(), files: await files.known() };
  }

  async function read(path: string) {
    await assertKnown(path);
    return { path, content: await repo.readFile(path), revision: await repo.head() };
  }

  /**
   * UC5: check on a copy, commit and push (ADR 0007), re-ingest, notify. Pending
   * prices ride along in the same commit (ADR 0008).
   */
  async function save(edit: {
    path: string;
    content: string;
    baseRevision: string;
  }): Promise<{ revision: string }> {
    await assertKnown(edit.path);
    const plan = await prices.pendingPlan();
    let pricesWritten = false;
    const revision = await repo.commit({
      message: `Edit ${edit.path} in the dashboard`,
      baseRevision: edit.baseRevision,
      changes: async (current) => {
        const merged = await withPendingPrices(plan, current, {
          path: edit.path,
          content: edit.content,
        });
        pricesWritten = merged.prices;
        return merged.changes;
      },
      check: (mainFile) => ledger.check(mainFile),
    });
    if (plan && pricesWritten) await state.deletePendingPrices(plan.pending);
    log.info({ event: "journal.save.done", path: edit.path, revision });
    await ingest.run();
    events.publish({ type: "revision", revision, processId: currentProcess()?.processId ?? "" });
    return { revision };
  }

  return { list, read, save };
}
export type Journal = ReturnType<typeof createJournal>;
