// Single-flight sync (ADR 0014): a trigger only marks that a sync is needed.
// While a run is in progress, any number of triggers cause exactly one more run,
// which logs and records their process ids as causedBy.
import { AppError } from "../domain/errors.ts";
import { currentProcess, newProcessId, runProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { Clock } from "../ports/clock.ts";
import type { SyncTrigger } from "../ports/jobs.ts";
import type { SyncRun, SyncTriggerKind } from "../ports/state.ts";

export function createSyncRunner(options: {
  run: () => Promise<{ outcome: "ok" | "skipped"; revision: string }>;
  record: (run: SyncRun) => Promise<void>;
  clock: Clock;
}): SyncTrigger & { idle(): Promise<void> } {
  let active: Promise<void> | null = null;
  let pending: { kind: SyncTriggerKind; causedBy: string[] } | null = null;

  async function once(kind: SyncTriggerKind, causedBy: string[]): Promise<void> {
    const processId = newProcessId();
    await runProcess(
      "sync",
      async () => {
        const startedAt = options.clock.now().toISOString();
        let result: {
          outcome: SyncRun["outcome"];
          revision: string | null;
          errorCode: string | null;
        };
        // Caught: the job runner's boundary (ADR 0012) — a failed sync is logged and recorded as
        // failed.
        try {
          const done = await options.run();
          result = { outcome: done.outcome, revision: done.revision, errorCode: null };
          log.info({
            event: "sync.done",
            trigger: kind,
            outcome: done.outcome,
            revision: done.revision,
          });
        } catch (error) {
          const errorCode = error instanceof AppError ? error.code : "internal";
          result = { outcome: "failed", revision: null, errorCode };
          log.error({ event: "sync.failed", trigger: kind, errorCode, err: error });
        }
        await options.record({
          processId,
          trigger: kind,
          causedBy,
          startedAt,
          finishedAt: options.clock.now().toISOString(),
          ...result,
        });
      },
      { processId, causedBy },
    );
  }

  async function loop(kind: SyncTriggerKind, causedBy: string[]): Promise<void> {
    await once(kind, causedBy);
    while (pending) {
      const next = pending;
      pending = null;
      await once(next.kind, next.causedBy);
    }
    active = null;
  }

  return {
    trigger(kind) {
      const cause = currentProcess()?.processId ?? newProcessId();
      if (active) {
        pending = { kind, causedBy: [...(pending?.causedBy ?? []), cause] };
        log.info({ event: "sync.coalesced", trigger: kind });
        return { running: true };
      }
      active = loop(kind, [cause]);
      return { running: false };
    },
    idle: async () => {
      while (active) await active;
    },
  };
}
