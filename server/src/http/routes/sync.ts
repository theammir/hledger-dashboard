import { Hono } from "hono";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";

export function syncRoutes(deps: Deps) {
  return new Hono<HttpEnv>()
    .post("/", (c) => c.json(deps.sync.trigger("manual"), 202))
    .get("/runs", async (c) => c.json(await deps.state.syncRuns(20)));
}
