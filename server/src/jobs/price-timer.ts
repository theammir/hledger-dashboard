import { runProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";

/** Daily price fetch (ADR 0008). Each tick is its own business process. */
export function startPriceTimer(options: {
  refresh: () => Promise<unknown>;
  intervalMs: number;
}): () => void {
  const timer = setInterval(() => {
    void runProcess("prices", async () => {
      try {
        await options.refresh();
      } catch (error) {
        log.error({ event: "prices.failed", err: error });
      }
    });
  }, options.intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
