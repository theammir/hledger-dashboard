import { currentProcess } from "../platform/context.ts";
import type { Deps } from "../ports/deps.ts";
import { ingest } from "./ingest.ts";

/** UC6 (ADR 0014): bring the cache up to the remote head. Stage A has no remote. */
export async function syncOnce(
  deps: Pick<Deps, "ledger" | "repo" | "cache" | "state" | "clock" | "accounts" | "events">,
): Promise<{ outcome: "ok" | "skipped"; revision: string }> {
  await deps.repo.fetch();
  const { revision, skipped } = await ingest(deps);
  if (!skipped)
    deps.events.publish({
      type: "revision",
      revision,
      processId: currentProcess()?.processId ?? "",
    });
  return { outcome: skipped ? "skipped" : "ok", revision };
}
