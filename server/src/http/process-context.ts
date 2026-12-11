import { createMiddleware } from "hono/factory";
import { isProcessId, newProcessId, runProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { HttpEnv } from "./env.ts";

/**
 * Opens one business process per request (ADR 0011). The web client sends one
 * X-Process-Id per user action, so all requests of that action share the id.
 */
export const processContext = createMiddleware<HttpEnv>(async (c, next) => {
  const incoming = c.req.header("x-process-id");
  const processId = incoming && isProcessId(incoming) ? incoming : newProcessId();
  c.set("processId", processId);
  c.header("X-Process-Id", processId);
  await runProcess(
    "http",
    async () => {
      const started = performance.now();
      await next();
      log.info({
        event: "http.request",
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        ms: Math.round(performance.now() - started),
      });
    },
    { processId },
  );
});
