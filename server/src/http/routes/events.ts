import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { Deps } from "../../ports/deps.ts";
import type { DashboardEvent } from "../../ports/events.ts";
import type { HttpEnv } from "../env.ts";

/** Live updates (spec UC5–UC7): at most once; clients refetch on reconnect. */
export function eventRoutes(deps: Deps) {
  return new Hono<HttpEnv>().get("/", (c) =>
    streamSSE(c, async (stream) => {
      const queue: DashboardEvent[] = [];
      let wake: () => void = () => {};
      const unsubscribe = deps.events.subscribe((event) => {
        queue.push(event);
        wake();
      });
      stream.onAbort(() => {
        unsubscribe();
        wake();
      });
      while (!stream.aborted) {
        const event = queue.shift();
        if (event) {
          await stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
          continue;
        }
        // Wait for an event, a disconnect, or the keep-alive tick. The timer is
        // cleared on wake so a closed connection does not linger for 15 s.
        await new Promise<void>((resolve) => {
          const tick = setTimeout(resolve, 15_000);
          wake = () => {
            clearTimeout(tick);
            resolve();
          };
        });
        if (!stream.aborted && queue.length === 0) {
          await stream.writeSSE({ event: "ping", data: "" });
        }
      }
      unsubscribe();
    }),
  );
}
