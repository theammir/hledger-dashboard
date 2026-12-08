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
      stream.onAbort(unsubscribe);
      while (!stream.aborted) {
        const event = queue.shift();
        if (event) {
          await stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
          continue;
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
          setTimeout(resolve, 15_000); // keep-alive tick
        });
        if (queue.length === 0) await stream.writeSSE({ event: "ping", data: "" });
      }
      unsubscribe();
    }),
  );
}
