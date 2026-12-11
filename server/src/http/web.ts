import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";

/**
 * The built web app (`web/dist`) served next to the API, so one process (and one
 * Docker image, ADR 0030) is the whole app. `/api/*` goes to the API with its own
 * error handler; any other path is a file of the build, or `index.html` so that a
 * reload on a client-side route still loads the app.
 */
export function withWebApp(
  api: { fetch: (request: Request) => Response | Promise<Response> },
  dir: string,
) {
  return new Hono()
    .all("/api/*", (c) => api.fetch(c.req.raw))
    .use("/*", serveStatic({ root: dir }))
    .get("/*", serveStatic({ root: dir, path: "index.html" }));
}
