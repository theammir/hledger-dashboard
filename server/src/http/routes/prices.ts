import { Hono } from "hono";
import { refreshPrices } from "../../app/prices.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";

export function priceRoutes(deps: Deps) {
  return new Hono<HttpEnv>().post("/refresh", async (c) => c.json(await refreshPrices(deps)));
}
