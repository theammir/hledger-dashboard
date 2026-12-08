import { Hono } from "hono";
import type { HttpEnv } from "./env.ts";
import { notFound, onError } from "./problem.ts";
import { processContext } from "./process-context.ts";

/** The /api app with process context and the one global error handler installed. */
export function createBaseApp() {
  const app = new Hono<HttpEnv>().basePath("/api");
  app.use(processContext);
  app.onError(onError);
  app.notFound(notFound);
  return app;
}
