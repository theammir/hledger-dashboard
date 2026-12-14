import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";

/** The commit the running build was made from (ADR 0033). */
export interface Version {   sha : string
}

// The commit as git prints it.
const SHA = /^[0-9a-fA-F]{40}$/;

/**
 * The image bakes the commit into `GIT_SHA` (ADR 0033). A build without it, such as
 * the dev server or a local `docker build`, reports "unknown" rather than a guess.
 */
export function versionFrom(gitSha: string | undefined): Version {
  return { sha: gitSha && SHA.test(gitSha) ? gitSha : "unknown" };
}

/**
 * The whole server: `/version`, the API under `/api/*` with its own error handler,
 * and, when `webDir` is set, the built web app (`web/dist`) next to them, so one
 * process (and one Docker image, ADR 0030) is the whole app. Any other path is then a
 * file of the build, or `index.html` so that a reload on a client-side route still
 * loads the app.
 *
 * `/version` sits outside `/api` because the deploy job and task 5 read it as the
 * staging environment's identity, not as part of the app's API.
 */
export function createServerApp(options: {
  api: { fetch: (request: Request) => Response | Promise<Response> };
  version: Version;
  webDir?: string | undefined;
}) {
  const app = new Hono()
    .get("/version", (c) => c.json(options.version))
    .all("/api/*", (c) => options.api.fetch(c.req.raw));
  if (options.webDir) {
    app
      .use("/*", serveStatic({ root: options.webDir }))
      .get("/*", serveStatic({ root: options.webDir, path: "index.html" }));
  }
  return app;
}
