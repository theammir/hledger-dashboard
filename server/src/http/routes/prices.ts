import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import {
  deletePriceSource,
  priceOverview,
  refreshPrices,
  savePriceSource,
  setPricesFile,
  testPriceSource,
} from "../../app/prices.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";
import { onInvalid } from "../validate.ts";

const Source = z.object({
  source: z.string().min(1),
  quote: z.string().nullable(),
  ticker: z.string().nullable(),
});

export function priceRoutes(deps: Deps) {
  return new Hono<HttpEnv>()
    .get("/", async (c) => c.json(await priceOverview(deps)))
    .post("/refresh", async (c) => c.json(await refreshPrices(deps)))
    .put(
      "/file",
      sValidator("json", z.object({ path: z.string().min(1), version: z.int().min(1) }), onInvalid),
      async (c) => c.json(await setPricesFile(deps, c.req.valid("json"))),
    )
    .post("/sources/:commodity/test", sValidator("json", Source, onInvalid), async (c) =>
      c.json(
        await testPriceSource(deps, {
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
          await savePriceSource(deps, { commodity: c.req.param("commodity"), ...source }, version),
        );
      },
    )
    .delete(
      "/sources/:commodity",
      sValidator("query", z.object({ version: z.coerce.number().int().min(1) }), onInvalid),
      async (c) => {
        await deletePriceSource(deps, c.req.param("commodity"), c.req.valid("query").version);
        return c.body(null, 204);
      },
    );
}
