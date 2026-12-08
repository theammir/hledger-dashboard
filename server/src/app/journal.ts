import { relative } from "node:path";
import { NotFoundError } from "../domain/errors.ts";
import { currentProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import { ingest } from "./ingest.ts";

type JournalDeps = Pick<
  Deps,
  "ledger" | "repo" | "cache" | "state" | "clock" | "accounts" | "events"
>;

async function knownFiles(deps: Pick<Deps, "ledger" | "repo">): Promise<string[]> {
  const main = deps.repo.mainFile();
  const root = main.slice(0, main.lastIndexOf("/"));
  return (await deps.ledger.files(main)).map((file) => relative(root, file));
}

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

/** UC5: check on a copy, commit and push (ADR 0007), re-ingest, notify. */
export async function saveJournalFile(
  deps: JournalDeps,
  edit: { path: string; content: string; baseRevision: string },
): Promise<{ revision: string }> {
  await assertKnown(deps, edit.path);
  const revision = await deps.repo.commit({
    message: `Edit ${edit.path} in the dashboard`,
    baseRevision: edit.baseRevision,
    changes: async () => [{ path: edit.path, content: edit.content }],
    check: (mainFile) => deps.ledger.check(mainFile),
  });
  log.info({ event: "journal.save.done", path: edit.path, revision });
  await ingest(deps);
  deps.events.publish({ type: "revision", revision, processId: currentProcess()?.processId ?? "" });
  return { revision };
}
