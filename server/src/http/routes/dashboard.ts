import { Hono } from "hono";
import type { Dashboard } from "../../app/dashboard.ts";
import type { HttpEnv } from "../env.ts";

export function dashboardRoutes(dashboard: Dashboard) {
  return new Hono<HttpEnv>().get("/", async (c) => c.json(await dashboard.load()));
}
