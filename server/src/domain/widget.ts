// The widget format of ADR 0013. Shared with web/ (package export "./widget"),
// which validates in the editor with the same schema.
import { z } from "zod";

export const RESERVED_PARAMS = ["from", "to", "interval", "currency"] as const;
const LAST = /^([1-9]\d{0,2})([DWMY])$/;

export const WindowSchema = z.union([
  z.literal("inherit"),
  z.literal("ytd"),
  z.object({ last: z.string().regex(LAST, "use <n><D|W|M|Y>, e.g. 12M") }),
]);
export const WindowChoiceSchema = z.union([
  z.literal("inherit"),
  z.literal("ytd"),
  z.string().regex(LAST, "use inherit, ytd or <n><D|W|M|Y>"),
]);

export const GridSchema = z
  .object({
    x: z.int().min(0).max(11),
    y: z.int().min(0).max(200),
    w: z.int().min(1).max(12),
    h: z.int().min(1).max(24),
  })
  .refine((g) => g.x + g.w <= 12, { message: "x + w must fit the 12-column grid", path: ["w"] });

const ParamName = z.string().regex(/^[a-z_][a-z0-9_]*$/);
const ParamValue = z.union([z.string(), z.number()]);
const Json = z.record(z.string(), z.unknown());

export const WidgetDefinitionSchema = z
  .object({
    title: z.string().min(1).max(80),
    window: WindowSchema.default("inherit"),
    windowChoices: z.array(WindowChoiceSchema).min(2).optional(),
    query: z.object({
      sql: z.string().min(1).max(20_000),
      params: z.record(ParamName, ParamValue).optional(),
    }),
    view: z.object({
      echarts: Json,
      seriesFor: z.object({ column: z.string().min(1), template: Json }).optional(),
    }),
    interactions: z
      .object({
        drilldown: z
          .object({ param: ParamName, from: z.string().min(1), when: z.string().min(1).optional() })
          .optional(),
      })
      .optional(),
  })
  .superRefine((def, ctx) => {
    for (const name of Object.keys(def.query.params ?? {})) {
      if ((RESERVED_PARAMS as readonly string[]).includes(name)) {
        ctx.addIssue({
          code: "custom",
          path: ["query", "params", name],
          message: `$${name} is set by the dashboard`,
        });
      }
    }
    const param = def.interactions?.drilldown?.param;
    if (param !== undefined && !(param in (def.query.params ?? {}))) {
      ctx.addIssue({
        code: "custom",
        path: ["interactions", "drilldown", "param"],
        message: `declare $${param} with a default in query.params`,
      });
    }
  });

export const WidgetOriginSchema = z.enum(["preset", "user", "llm"]);

export type WidgetDefinitionInput = z.input<typeof WidgetDefinitionSchema>;
export type WidgetDefinition = z.output<typeof WidgetDefinitionSchema>;
export type Grid = z.infer<typeof GridSchema>;
export type WidgetOrigin = z.infer<typeof WidgetOriginSchema>;

export interface Widget {
  id: string;
  definition: WidgetDefinition;
  grid: Grid;
  origin: WidgetOrigin;
  version: number;
  updatedAt: string;
}
