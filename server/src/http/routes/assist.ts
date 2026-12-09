import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import { assist } from "../../app/assist.ts";
import { DraftSchema, TurnsSchema } from "../../domain/draft-schema.ts";
import { isIsoDate } from "../../domain/period.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";
import { onInvalid } from "../validate.ts";

const Body = z.object({
  sectionId: z.string().min(1),
  widgetId: z.string().min(1).optional(),
  prompt: z.string().trim().min(1).max(4000),
  draft: DraftSchema,
  turns: TurnsSchema.optional(),
  range: z
    .object({
      from: z.string().refine(isIsoDate, "use YYYY-MM-DD"),
      to: z.string().refine(isIsoDate, "use YYYY-MM-DD"),
    })
    .optional(),
});

/** UC8 (ADR 0020): one prompt in, a merged draft or the model's answer out. Nothing is saved. */
export function assistRoutes(deps: Deps) {
  return new Hono<HttpEnv>().post("/", sValidator("json", Body, onInvalid), async (c) =>
    c.json(await assist(deps, c.req.valid("json"))),
  );
}
