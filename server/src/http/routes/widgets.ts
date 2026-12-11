import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Widgets } from "../../app/widgets.ts";
import { BUCKETS, isIsoDate } from "../../domain/period.ts";
import { GridSchema, WindowChoiceSchema } from "../../domain/widget.ts";
import type { HttpEnv } from "../env.ts";
import { onInvalid } from "../validate.ts";

const IsoDate = z.string().refine(isIsoDate, "use YYYY-MM-DD");
// The definition is checked by the use case (ADR 0027), which reports its problems as 422.
const Body = z.object({
  sectionId: z.string().min(1),
  definition: z.record(z.string(), z.unknown()),
  grid: GridSchema,
});
const DataBody = z.object({
  from: IsoDate,
  to: IsoDate,
  bucket: z.enum(BUCKETS).optional(),
  window: WindowChoiceSchema.optional(),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

export function widgetRoutes(widgets: Widgets) {
  return (
    new Hono<HttpEnv>()
      // A definition that is not saved yet: the assistant's preview (ADR 0020).
      // Registered before "/:id/data", which would otherwise take "preview" as an id.
      .post(
        "/preview/data",
        sValidator(
          "json",
          DataBody.extend({ definition: z.record(z.string(), z.unknown()) }),
          onInvalid,
        ),
        async (c) => {
          const { definition, ...request } = c.req.valid("json");
          return c.json(await widgets.preview(definition, request));
        },
      )
      .post("/", sValidator("json", Body, onInvalid), async (c) => {
        const { sectionId, definition, grid } = c.req.valid("json");
        return c.json(await widgets.create({ sectionId, definition, grid }), 201);
      })
      .put(
        "/:id",
        sValidator("json", Body.extend({ version: z.int().min(1) }), onInvalid),
        async (c) => {
          const { sectionId, definition, grid, version } = c.req.valid("json");
          return c.json(
            await widgets.update(c.req.param("id"), {
              sectionId,
              definition,
              grid,
              version,
            }),
          );
        },
      )
      .delete(
        "/:id",
        sValidator("query", z.object({ version: z.coerce.number().int().min(1) }), onInvalid),
        async (c) => {
          await widgets.remove(c.req.param("id"), c.req.valid("query").version);
          return c.body(null, 204);
        },
      )
      .post("/:id/data", sValidator("json", DataBody, onInvalid), async (c) =>
        c.json(await widgets.run(c.req.param("id"), c.req.valid("json"))),
      )
  );
}
