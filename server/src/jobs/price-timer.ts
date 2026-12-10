import { runProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";

/**
 * Daily price fetch (ADR 0008), plus one run at startup so a server that was down
 * catches up. Each run is its own business process.
 */
export function startPriceTimer(options: {
  refresh: () => Promise<unknown>;
  intervalMs: number;
}): () => void {
  const tick = () =>
    void runProcess("prices", async () => {
      // Caught: the job runner's boundary (ADR 0012) — a failed daily refresh is logged; the timer
      // goes on.
      try {
        await options.refresh();
      } catch (error) {
        log.error({ event: "prices.failed", err: error });
      }
    });
  tick();
  const timer = setInterval(tick, options.intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
