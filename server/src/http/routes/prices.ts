import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Prices } from "../../app/prices.ts";
import type { HttpEnv } from "../env.ts";
import { onInvalid } from "../validate.ts";

const Source = z.object({
  source: z.string().min(1),
  quote: z.string().nullable(),
  ticker: z.string().nullable(),
});

export function priceRoutes(prices: Prices) {
  return new Hono<HttpEnv>()
    .get("/", async (c) => c.json(await prices.overview()))
    .post("/refresh", async (c) => c.json(await prices.refresh()))
    .put(
      "/file",
      sValidator("json", z.object({ path: z.string().min(1), version: z.int().min(1) }), onInvalid),
      async (c) => c.json(await prices.setPricesFile(c.req.valid("json"))),
    )
    .post("/sources/:commodity/test", sValidator("json", Source, onInvalid), async (c) =>
      c.json(
        await prices.test({
          commodity: c.req.param("commodity"),
          ...c.req.valid("json"),
        }),
      ),
    )
    .put(
      "/sources/:commodity",
      sValidator("json", Source.extend({ version: z.int().min(1).nullable() }), onInvalid),
      async (c) => {
        const { version, ...source } = c.req.valid("json");
        return c.json(
          await prices.save({ commodity: c.req.param("commodity"), ...source }, version),
        );
      },
    )
    .delete(
      "/sources/:commodity",
      sValidator("query", z.object({ version: z.coerce.number().int().min(1) }), onInvalid),
      async (c) => {
        await prices.remove(c.req.param("commodity"), c.req.valid("query").version);
        return c.body(null, 204);
      },
    );
}
