import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import { saveDraft } from "../../app/assist.ts";
import type { Sections } from "../../app/sections.ts";
import { DraftSchema } from "../../domain/draft-schema.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";
import { onInvalid } from "../validate.ts";

// The fields are checked by the use case, which reports them as 422 (ADR 0019).
const Body = z.object({ title: z.unknown(), collapsed: z.unknown() });

export function sectionRoutes(sections: Sections, deps: Deps) {
  return new Hono<HttpEnv>()
    .post("/", sValidator("json", Body, onInvalid), async (c) =>
      c.json(await sections.create(c.req.valid("json")), 201),
    )
    .post(
      "/:id/draft",
      sValidator("json", z.object({ changes: DraftSchema }), onInvalid),
      async (c) => c.json(await saveDraft(deps, c.req.param("id"), c.req.valid("json").changes)),
    )
    .put(
      "/:id",
      sValidator(
        "json",
        Body.extend({ move: z.enum(["up", "down"]).optional(), version: z.int().min(1) }),
        onInvalid,
      ),
      async (c) => c.json(await sections.update(c.req.param("id"), c.req.valid("json"))),
    )
    .delete(
      "/:id",
      sValidator("query", z.object({ version: z.coerce.number().int().min(1) }), onInvalid),
      async (c) => {
        await sections.remove(c.req.param("id"), c.req.valid("query").version);
        return c.body(null, 204);
      },
    );
}
