// UC8: the assistant (ADR 0020). One prompt runs a short tool loop: the model
// reads the section with the draft laid over it, may read single widgets, and
// ends by proposing changes, which are checked like the widget editor's and
// merged into the draft. Nothing is saved until saveDraft().
import {
  type Draft,
  type DraftItem,
  mergeProposal,
  overlay,
  type Proposal,
  type StoredWidget,
} from "../domain/draft.ts";
import { ProposalSchema } from "../domain/draft-schema.ts";
import {
  ConflictError,
  type FieldError,
  UnavailableError,
  ValidationError,
} from "../domain/errors.ts";
import { type Widget, WidgetDefinitionSchema } from "../domain/widget.ts";
import { currentProcess, runProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import type { ChatMessage, Inference, ToolCall, ToolSpec } from "../ports/inference.ts";
import { systemPrompt } from "./assist-prompt.ts";
import { checkSection } from "./sections.ts";
import { checked, definitionProblems, sampleParams } from "./widgets.ts";

export const LIMITS = { rounds: 8, failedProposals: 3, ms: 90_000 };

type AssistDeps = Pick<Deps, "state" | "clock" | "cache" | "accounts" | "inference">;

export interface AssistRequest {
  sectionId: string;
  /** The widget the prompt was opened on; the model gets its full definition. */
  widgetId?: string | undefined;
  prompt: string;
  draft: Draft;
}

export type AssistResult =
  | { outcome: "proposed"; summary: string; draft: Draft }
  /** The model answered in text: a question, or why it cannot do it. The draft is unchanged. */
  | { outcome: "answered"; message: string; draft: Draft };

const TOOLS: ToolSpec[] = [
  {
    name: "get_widget",
    description:
      "The full definition and grid of one widget: of this section, or of another section to copy from.",
    parameters: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "propose_changes",
    description:
      "Propose every change to this section at once. The user previews them before saving.",
    parameters: {
      type: "object",
      properties: {
        summary: { type: "string", description: "One or two sentences for the user." },
        changes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              op: { type: "string", enum: ["add", "replace", "remove"] },
              widgetId: { type: "string", description: "For replace and remove." },
              definition: {
                type: "object",
                description: "The whole widget definition, for add and replace.",
              },
              grid: {
                type: "object",
                properties: {
                  x: { type: "integer" },
                  y: { type: "integer" },
                  w: { type: "integer" },
                  h: { type: "integer" },
                },
              },
            },
            required: ["op"],
          },
        },
      },
      required: ["summary", "changes"],
    },
  },
];

export function assistant(deps: Pick<Deps, "inference">): { model: string } | null {
  return deps.inference ? { model: deps.inference.model } : null;
}

const inSection = (widgets: Widget[], sectionId: string): StoredWidget[] =>
  widgets.filter((w) => w.sectionId === sectionId);

/** Draft entries must name widgets of this section; the browser could send anything. */
function checkDraftTargets(stored: readonly StoredWidget[], draft: Draft) {
  const errors = draft.flatMap((change, i) =>
    change.op !== "add" && !stored.some((w) => w.id === change.widgetId)
      ? [{ path: `draft.${i}.widgetId`, message: `no widget "${change.widgetId}" in this section` }]
      : [],
  );
  if (errors.length > 0) throw new ValidationError("The draft names unknown widgets", errors);
}

async function tablesText(deps: Pick<Deps, "cache">): Promise<string> {
  const { rows } = await deps.cache.query(
    `SELECT table_name, string_agg(column_name || ' ' || data_type, ', ' ORDER BY ordinal_position) AS cols
     FROM information_schema.columns WHERE table_schema = 'w1'
     GROUP BY table_name ORDER BY table_name`,
    {},
  );
  return rows.map((r) => `${r.table_name}: ${r.cols}`).join("\n");
}

/** One line per widget: enough to choose what to read with get_widget. */
async function summaryLine(deps: AssistDeps, item: DraftItem): Promise<string> {
  const def = item.definition as LooseDefinition;
  // Saved widgets and draft entries have passed the schema already.
  const parsed = WidgetDefinitionSchema.safeParse(item.definition);
  const described = parsed.success
    ? await deps.cache.describe(parsed.data.query.sql, await sampleParams(deps, parsed.data))
    : { error: "invalid definition" };
  const columns =
    "error" in described ? `query fails: ${described.error}` : described.columns.join(", ");
  const { x, y, w, h } = item.grid;
  return [
    `- ${item.id}${item.mark === "added" ? " (new in this draft)" : ""}: "${def.title ?? ""}"`,
    `grid ${x},${y} ${w}x${h}`,
    `charts: ${chartTypes(def)}`,
    `columns: ${columns}`,
    ...(def.query?.params ? [`params: ${JSON.stringify(def.query.params)}`] : []),
    ...(def.follows ? [`follows: ${JSON.stringify(def.follows)}`] : []),
    ...(def.interactions ? [`interactions: ${JSON.stringify(def.interactions)}`] : []),
  ].join(" | ");
}

type LooseDefinition = {
  title?: string;
  query?: { params?: Record<string, unknown> };
  view?: { echarts?: { series?: unknown } };
  follows?: unknown;
  interactions?: unknown;
};

const chartTypes = (def: LooseDefinition) =>
  [def.view?.echarts?.series ?? []]
    .flat()
    .map((s) => (s as { type?: string }).type ?? "?")
    .join(", ") || "graphic";

async function firstMessages(
  deps: AssistDeps,
  request: AssistRequest,
  sectionTitle: string,
  items: DraftItem[],
  elsewhere: readonly { widget: Widget; section: string }[],
): Promise<ChatMessage[]> {
  const settings = await deps.state.getSettings();
  const accounts = await deps.cache.query("SELECT name FROM account ORDER BY name", {});
  const focus = request.widgetId ? items.find((i) => i.id === request.widgetId) : undefined;
  const lines = await Promise.all(items.map((item) => summaryLine(deps, item)));
  return [
    {
      role: "system",
      content: systemPrompt({
        columns: await tablesText(deps),
        roles: Object.keys(deps.accounts.roles),
        accounts: accounts.rows.map((r) => String(r.name)),
        commodities: (await deps.cache.commodities()).map((c) => `${c.symbol} (${c.kind})`),
        mainCurrency: settings.mainCurrency,
        today: deps.clock.today(),
      }),
    },
    {
      role: "user",
      content: [
        `Section "${sectionTitle}" has these widgets:`,
        lines.length > 0 ? lines.join("\n") : "(none yet)",
        ...(elsewhere.length > 0
          ? [
              "Widgets of other sections, to read with get_widget and copy from (not to change):",
              elsewhere
                .map(
                  ({ widget, section }) =>
                    `- ${widget.id}: "${widget.definition.title}" in "${section}" | charts: ${chartTypes(widget.definition as LooseDefinition)}`,
                )
                .join("\n"),
            ]
          : []),
        ...(focus
          ? [
              `The request is about widget ${focus.id}:`,
              JSON.stringify({ definition: focus.definition, grid: focus.grid }),
            ]
          : []),
        `Request: ${request.prompt}`,
      ].join("\n\n"),
    },
  ];
}

/** Checks a proposal; on success the merged draft, otherwise errors for the model. */
async function tryProposal(
  deps: AssistDeps,
  stored: readonly StoredWidget[],
  draft: Draft,
  args: unknown,
): Promise<{ proposal: Proposal; draft: Draft } | { errors: FieldError[] }> {
  const parsed = ProposalSchema.safeParse(args);
  if (!parsed.success) {
    return {
      errors: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    };
  }
  const problems = (
    await Promise.all(
      parsed.data.changes.map(async (change, i) =>
        change.op === "remove"
          ? []
          : (
              await definitionProblems(deps, change.definition)
            ).map((p) => ({
              path: `changes.${i}.definition.${p.path}`,
              message: p.message,
            })),
      ),
    )
  ).flat();
  if (problems.length > 0) return { errors: problems };
  const merged = mergeProposal(stored, draft, parsed.data.changes);
  return "errors" in merged ? merged : { proposal: parsed.data, draft: merged.draft };
}

function errorText(errors: readonly FieldError[]): string {
  return `Rejected, nothing was changed. Fix these and call propose_changes again:\n${errors
    .map((e) => `- ${e.path}: ${e.message}`)
    .join("\n")}`;
}

async function loop(
  deps: AssistDeps,
  inference: Inference,
  request: AssistRequest,
): Promise<AssistResult> {
  const sections = await deps.state.listSections();
  const section = sections.find((s) => s.id === request.sectionId);
  await checkSection(deps, request.sectionId);
  const widgets = await deps.state.listWidgets();
  const stored = inSection(widgets, request.sectionId);
  checkDraftTargets(stored, request.draft);
  const items = overlay(stored, request.draft).filter((i) => i.mark !== "removed");
  const elsewhere = widgets
    .filter((w) => w.sectionId !== request.sectionId)
    .map((widget) => ({
      widget,
      section: sections.find((s) => s.id === widget.sectionId)?.title ?? "",
    }));
  const messages = await firstMessages(deps, request, section?.title ?? "", items, elsewhere);
  const signal = AbortSignal.timeout(LIMITS.ms);
  let failed = 0;
  let lastErrors: FieldError[] = [];

  for (let round = 1; round <= LIMITS.rounds; round++) {
    const started = performance.now();
    const reply = await inference.complete({ messages, tools: TOOLS, signal });
    log.info({
      event: "assist.round",
      round,
      tools: reply.toolCalls.map((c) => c.name),
      promptTokens: reply.usage?.promptTokens,
      completionTokens: reply.usage?.completionTokens,
      ms: Math.round(performance.now() - started),
    });
    if (reply.toolCalls.length === 0) {
      return {
        outcome: "answered",
        message: reply.content?.trim() || "The model gave no answer.",
        draft: request.draft,
      };
    }
    messages.push({ role: "assistant", content: reply.content, toolCalls: reply.toolCalls });
    for (const call of reply.toolCalls) {
      const readable = [...items, ...elsewhere.map((e) => e.widget)];
      const result = await runTool(deps, stored, readable, request.draft, call);
      if ("done" in result) {
        log.info({ event: "assist.proposed", rounds: round, changes: result.changes });
        return { outcome: "proposed", summary: result.summary, draft: result.draft };
      }
      if (result.rejected) {
        failed += 1;
        lastErrors = result.rejected;
        if (failed >= LIMITS.failedProposals) {
          throw new ValidationError(
            `The model's changes failed the checks ${failed} times`,
            lastErrors,
          );
        }
      }
      messages.push({ role: "tool", toolCallId: call.id, content: result.text });
    }
  }
  throw new ValidationError(`The model did not finish in ${LIMITS.rounds} rounds`, lastErrors);
}

type ToolResult =
  | { text: string; rejected?: FieldError[] }
  | { done: true; summary: string; draft: Draft; changes: number };

async function runTool(
  deps: AssistDeps,
  stored: readonly StoredWidget[],
  readable: readonly { id: string; definition: unknown; grid: unknown }[],
  draft: Draft,
  call: ToolCall,
): Promise<ToolResult> {
  if (call.invalid) return { text: `The arguments were ${call.invalid}. Send JSON.` };
  if (call.name === "get_widget") {
    const id = (call.arguments as { id?: unknown } | undefined)?.id;
    const item = readable.find((i) => i.id === id);
    return {
      text: item
        ? JSON.stringify({ id: item.id, definition: item.definition, grid: item.grid })
        : `No widget "${String(id)}".`,
    };
  }
  if (call.name === "propose_changes") {
    const result = await tryProposal(deps, stored, draft, call.arguments);
    if ("errors" in result) return { text: errorText(result.errors), rejected: result.errors };
    return {
      done: true,
      summary: result.proposal.summary,
      draft: result.draft,
      changes: result.proposal.changes.length,
    };
  }
  return { text: `There is no tool "${call.name}". Use get_widget or propose_changes.` };
}

/** UC8: one prompt; runs as its own process, caused by the request (ADR 0011). */
export async function assist(deps: AssistDeps, request: AssistRequest): Promise<AssistResult> {
  const inference = deps.inference;
  if (!inference) {
    throw new UnavailableError("The assistant is off: set AI_API_KEY and AI_MODEL");
  }
  const parent = currentProcess()?.processId;
  return runProcess("assist", () => loop(deps, inference, request), {
    causedBy: parent ? [parent] : undefined,
  });
}

/**
 * Saves a draft as it was previewed: every change is checked first, and a widget
 * changed since the draft was based on it fails the whole save with Conflict.
 */
export async function saveDraft(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  sectionId: string,
  draft: Draft,
): Promise<{ added: string[]; replaced: string[]; removed: string[] }> {
  if (draft.length === 0) throw new ValidationError("The draft has no changes");
  await checkSection(deps, sectionId);
  const stored = inSection(await deps.state.listWidgets(), sectionId);
  checkDraftTargets(stored, draft);
  const planned = [];
  for (const change of draft) {
    if (change.op !== "add") {
      const current = stored.find((w) => w.id === change.widgetId);
      if (current?.version !== change.baseVersion) {
        throw new ConflictError(
          `Widget ${change.widgetId} changed since the draft was made; drop the draft and ask again`,
        );
      }
    }
    planned.push(
      change.op === "remove"
        ? { change, definition: null }
        : { change, definition: await checked(deps, change.definition as never) },
    );
  }
  const result = { added: [] as string[], replaced: [] as string[], removed: [] as string[] };
  for (const { change, definition } of planned) {
    if (change.op === "add" && definition) {
      const widget = await deps.state.insertWidget({
        sectionId,
        definition,
        grid: change.grid,
        origin: "llm",
      });
      result.added.push(widget.id);
    } else if (change.op === "replace" && definition) {
      await deps.state.updateWidget(
        change.widgetId,
        { sectionId, definition, grid: change.grid },
        change.baseVersion,
      );
      result.replaced.push(change.widgetId);
    } else if (change.op === "remove") {
      await deps.state.deleteWidget(change.widgetId, change.baseVersion);
      result.removed.push(change.widgetId);
    }
  }
  log.info({ event: "assist.saved", ...result });
  return result;
}
