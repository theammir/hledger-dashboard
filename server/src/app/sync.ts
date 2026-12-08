import { currentProcess } from "../platform/context.ts";
import type { Deps } from "../ports/deps.ts";
import { ingest } from "./ingest.ts";
import { commitPendingPrices } from "./prices.ts";

/**
 * UC6 (ADR 0014): bring the cache up to the remote head. Step 1 fetches; when
 * that brought a push, pending prices follow it in a commit of their own (ADR
 * 0008), so the service never commits on a poll that found nothing new.
 */
export async function syncOnce(
  deps: Pick<
    Deps,
    "ledger" | "repo" | "cache" | "state" | "clock" | "accounts" | "events" | "prices"
  >,
): Promise<{ outcome: "ok" | "skipped"; revision: string }> {
  const ingested = await deps.cache.revision();
  const fetched = await deps.repo.fetch();
  if (fetched !== ingested) await commitPendingPrices(deps);
  const { revision, skipped } = await ingest(deps);
  if (!skipped)
    deps.events.publish({
      type: "revision",
      revision,
      processId: currentProcess()?.processId ?? "",
    });
  return { outcome: skipped ? "skipped" : "ok", revision };
}
