import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import { setMainCurrency } from "../../app/settings.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";
import { onInvalid } from "../validate.ts";

export function settingsRoutes(deps: Deps) {
  return new Hono<HttpEnv>().put(
    "/main-currency",
    sValidator(
      "json",
      z.object({ currency: z.string().min(1), version: z.int().min(1) }),
      onInvalid,
    ),
    async (c) => c.json(await setMainCurrency(deps, c.req.valid("json"))),
  );
}
