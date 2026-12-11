import { log } from "../platform/log.ts";
import type { SyncTrigger } from "../ports/jobs.ts";

/**
 * Polling covers missed webhooks and remotes without them (ADR 0007). A tick only
 * triggers the single-flight sync, so it never overlaps a running one (ADR 0014).
 */
export function startPolling(options: { sync: SyncTrigger; intervalMs: number }): () => void {
  if (options.intervalMs <= 0) {
    log.info({ event: "sync.polling_off" });
    return () => {};
  }
  const timer = setInterval(() => options.sync.trigger("poll"), options.intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
