import { currentProcess } from "../platform/context.ts";
import type { Deps } from "../ports/deps.ts";
import type { Ingest } from "./ingest.ts";
import type { Prices } from "./prices.ts";

/** UC6, over its ports (ADR 0028). The job runner in jobs/ decides when it runs. */
export function createSync(
  deps: Pick<Deps, "repo" | "cache" | "state" | "events"> & { ingest: Ingest; prices: Prices },
) {
  const { repo, cache, state, events, ingest, prices } = deps;

  /**
   * UC6 (ADR 0014): bring the cache up to the remote head. Step 1 fetches; when
   * that brought a push, pending prices follow it in a commit of their own (ADR
   * 0008), so the service never commits on a poll that found nothing new.
   */
  async function once(): Promise<{ outcome: "ok" | "skipped"; revision: string }> {
    const ingested = await cache.revision();
    const fetched = await repo.fetch();
    if (fetched !== ingested) await prices.commitPending();
    const { revision, skipped } = await ingest.run();
    if (!skipped)
      events.publish({
        type: "revision",
        revision,
        processId: currentProcess()?.processId ?? "",
      });
    return { outcome: skipped ? "skipped" : "ok", revision };
  }

  return { once, runs: (limit: number) => state.syncRuns(limit) };
}
export type Sync = ReturnType<typeof createSync>;
