import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Assistant } from "../../app/assist.ts";
import { DraftSchema, TurnsSchema } from "../../domain/draft-schema.ts";
import { UnavailableError } from "../../domain/errors.ts";
import { isIsoDate } from "../../domain/period.ts";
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
export function assistRoutes(assistant: Assistant | null) {
  return new Hono<HttpEnv>().post("/", sValidator("json", Body, onInvalid), async (c) => {
    if (!assistant) {
      throw new UnavailableError("The assistant is off: set AI_API_KEY and AI_MODEL");
    }
    return c.json(await assistant.ask(c.req.valid("json")));
  });
}
