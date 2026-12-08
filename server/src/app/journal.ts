import { NotFoundError } from "../domain/errors.ts";
import { currentProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import { knownFiles } from "./files.ts";
import { ingest } from "./ingest.ts";
import { pendingPricesPlan, withPendingPrices } from "./prices.ts";

type JournalDeps = Pick<
  Deps,
  "ledger" | "repo" | "cache" | "state" | "clock" | "accounts" | "events"
>;

/** Only files hledger reads are editable; anything else is "not found". */
async function assertKnown(deps: Pick<Deps, "ledger" | "repo">, path: string): Promise<void> {
  if (!(await knownFiles(deps)).includes(path)) throw new NotFoundError(`No journal file ${path}`);
}

export async function listJournalFiles(deps: Pick<Deps, "ledger" | "repo">) {
  return { revision: await deps.repo.head(), files: await knownFiles(deps) };
}

export async function readJournalFile(deps: Pick<Deps, "ledger" | "repo">, path: string) {
  await assertKnown(deps, path);
  return { path, content: await deps.repo.readFile(path), revision: await deps.repo.head() };
}

/**
 * UC5: check on a copy, commit and push (ADR 0007), re-ingest, notify. Pending
 * prices ride along in the same commit (ADR 0008).
 */
export async function saveJournalFile(
  deps: JournalDeps,
  edit: { path: string; content: string; baseRevision: string },
): Promise<{ revision: string }> {
  await assertKnown(deps, edit.path);
  const plan = await pendingPricesPlan(deps);
  let pricesWritten = false;
  const revision = await deps.repo.commit({
    message: `Edit ${edit.path} in the dashboard`,
    baseRevision: edit.baseRevision,
    changes: async (read) => {
      const merged = await withPendingPrices(plan, read, {
        path: edit.path,
        content: edit.content,
      });
      pricesWritten = merged.prices;
      return merged.changes;
    },
    check: (mainFile) => deps.ledger.check(mainFile),
  });
  if (plan && pricesWritten) await deps.state.deletePendingPrices(plan.pending);
  log.info({ event: "journal.save.done", path: edit.path, revision });
  await ingest(deps);
  deps.events.publish({ type: "revision", revision, processId: currentProcess()?.processId ?? "" });
  return { revision };
}
