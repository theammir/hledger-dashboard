// Request checks for the assistant's draft and the model's proposals (ADR 0020).
// The types they produce are declared in draft.ts, which the web app imports.
import { z } from "zod";
import type { AssistTurn, Draft, Proposal } from "./draft.ts";
import { GridSchema } from "./widget.ts";

const Json = z.record(z.string(), z.unknown());
const WidgetId = z.string().min(1).max(64);
const Version = z.int().min(1);

export const DraftSchema: z.ZodType<Draft> = z
  .array(
    z.discriminatedUnion("op", [
      z.object({
        op: z.literal("add"),
        id: z.string().regex(/^draft-\d+$/),
        definition: Json,
        grid: GridSchema,
      }),
      z.object({
        op: z.literal("replace"),
        widgetId: WidgetId,
        baseVersion: Version,
        definition: Json,
        grid: GridSchema,
      }),
      z.object({ op: z.literal("remove"), widgetId: WidgetId, baseVersion: Version }),
    ]),
  )
  .max(50);

/** The draft's earlier turns, as the browser kept them (ADR 0023). */
export const TurnsSchema: z.ZodType<AssistTurn[]> = z
  .array(
    z.object({
      prompt: z.string().max(4000),
      reply: z.string().max(4000),
      changes: z
        .array(
          z.object({
            id: WidgetId,
            title: z.string().max(200),
            op: z.enum(["added", "changed", "removed", "put back"]),
          }),
        )
        .max(50),
    }),
  )
  .max(30);

export const ProposalSchema: z.ZodType<Proposal> = z.object({
  summary: z.string().min(1).max(2000),
  changes: z
    .array(
      z.discriminatedUnion("op", [
        z.object({ op: z.literal("add"), definition: Json, grid: GridSchema.optional() }),
        z.object({
          op: z.literal("replace"),
          widgetId: WidgetId,
          // FEEDBACK(task2): the model resized with a replace that had no definition,
          // three times. See tasks/task2/ai/32-feedback-resize-needs-whole-definition.md
          definition: z.record(z.string(), z.unknown(), {
            error: (issue) =>
              issue.input === undefined
                ? 'a replace sends the whole definition; to move or resize only, use {op: "move", widgetId, grid}'
                : undefined,
          }),
          grid: GridSchema.optional(),
        }),
        z.object({ op: z.literal("move"), widgetId: WidgetId, grid: GridSchema }),
        z.object({ op: z.literal("remove"), widgetId: WidgetId }),
      ]),
    )
    .min(1)
    .max(20),
});
