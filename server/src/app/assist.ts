// UC8: the assistant (ADR 0020, amended by 0022 and 0023). One prompt runs a short
// tool loop: the model gets the draft's earlier turns, reads the section with the
// draft laid over it, may read single widgets (with their saved version when the
// draft changed them), and proposes changes, which are checked like the widget
// editor's and merged into the draft. A proposal that passes is answered with a
// sample of its rows; the model then calls finish or proposes fixes. Every turn is
// logged under the prompt's process id, and one assist_run row counts what it
// used. Nothing is saved until saveDraft().
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type AssistTurn,
  type Draft,
  type DraftItem,
  mergeProposal,
  overlaps,
  overlay,
  type Proposal,
  type StoredWidget,
  turnChanges,
  unknownWidget,
} from "../domain/draft.ts";
import { ProposalSchema } from "../domain/draft-schema.ts";
import {
  AppError,
  ConflictError,
  type FieldError,
  UnavailableError,
  ValidationError,
} from "../domain/errors.ts";
import { type Widget, WidgetDefinitionSchema } from "../domain/widget.ts";
import { currentProcess, runProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import type { ChatMessage, Completion, Inference, ToolCall, ToolSpec } from "../ports/inference.ts";
import type { AssistRun } from "../ports/state.ts";
import { shortIds } from "./assist-ids.ts";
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
  /** The draft's earlier prompts and what came of them (ADR 0023). */
  turns?: AssistTurn[] | undefined;
  /** The range the dashboard shows; the model sees its result over it (ADR 0022). */
  range?: { from: string; to: string } | undefined;
}

/** Every result carries the turn it adds, for the browser to keep with the draft. */
export type AssistResult =
  | { outcome: "proposed"; summary: string; draft: Draft; turn: AssistTurn }
  /** The model answered in text: a question, or why it cannot do it. The draft is unchanged. */
  | { outcome: "answered"; message: string; draft: Draft; turn: AssistTurn };

const TOOLS: ToolSpec[] = [
  {
    name: "get_widget",
    description:
      "The full definition and grid of one widget: of this section, or of another section to copy from. For a widget this draft changed or removed, also its saved version.",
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
              op: { type: "string", enum: ["add", "replace", "move", "remove"] },
              widgetId: { type: "string", description: "For replace, move and remove." },
              definition: {
                type: "object",
                description: "The whole widget definition, for add and replace.",
              },
              grid: {
                type: "object",
                description:
                  "Where the widget goes; required for move, which changes nothing else.",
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
  {
    name: "finish",
    description:
      "End the turn after propose_changes was accepted and its rows look right. The proposal stays as the preview.",
    parameters: {
      type: "object",
      properties: {
        summary: { type: "string", description: "One or two sentences for the user." },
      },
      required: ["summary"],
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
    `- ${item.id}${item.mark ? MARKS[item.mark] : ""}: "${def.title ?? ""}"`,
    `grid ${x},${y} ${w}x${h}`,
    `charts: ${chartTypes(def)}`,
    `columns: ${columns}`,
    ...(def.query?.params ? [`params: ${JSON.stringify(def.query.params)}`] : []),
    ...(def.follows ? [`follows: ${JSON.stringify(def.follows)}`] : []),
    ...(def.interactions ? [`interactions: ${JSON.stringify(def.interactions)}`] : []),
  ].join(" | ");
}

const MARKS = {
  added: " (new in this draft)",
  replaced: " (changed in this draft)",
  removed: " (removed in this draft)",
} as const;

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
    ...(request.turns ?? []).flatMap(turnMessages),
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

/**
 * An earlier turn as the chat it was: the prompt, then the reply with the widgets
 * it touched. Its tool calls and rejections are left out (ADR 0023).
 */
function turnMessages(turn: AssistTurn): ChatMessage[] {
  const changed = turn.changes.map((c) => `${c.op} ${c.id} "${c.title}"`).join("; ");
  return [
    { role: "user", content: turn.prompt },
    {
      role: "assistant",
      content: changed ? `${turn.reply}\n(${changed})` : turn.reply,
      toolCalls: [],
    },
  ];
}

/**
 * A replace that brings a saved widget back to its saved definition and grid is
 * no change: it leaves the draft, so "put it back" empties that entry rather than
 * leaving a "changed" widget that equals the saved one.
 */
function withoutNoOps(stored: readonly StoredWidget[], draft: Draft): Draft {
  // JSON drops keys whose value is undefined, which parsing may add.
  const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;
  return draft.filter((c) => {
    if (c.op !== "replace") return true;
    const saved = stored.find((w) => w.id === c.widgetId);
    const parsed = WidgetDefinitionSchema.safeParse(c.definition);
    return !(
      saved &&
      parsed.success &&
      isDeepStrictEqual(plain(parsed.data), plain(saved.definition)) &&
      isDeepStrictEqual(plain(c.grid), plain(saved.grid))
    );
  });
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
        change.op === "remove" || change.op === "move"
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
  if ("errors" in merged) return merged;
  const next = withoutNoOps(stored, merged.draft);
  const crowded = overlapErrors(stored, draft, next, parsed.data.changes);
  return crowded.length > 0 ? { errors: crowded } : { proposal: parsed.data, draft: next };
}

/**
 * ADR 0024: a tile this proposal adds, replaces or moves must not overlap another
 * tile the draft keeps; the page would push one of them down. Errors point at the
 * change that placed the tile.
 */
function overlapErrors(
  stored: readonly StoredWidget[],
  before: Draft,
  after: Draft,
  changes: Proposal["changes"],
): FieldError[] {
  const earlier = new Set(before.flatMap((c) => (c.op === "add" ? [c.id] : [])));
  const newIds = after.flatMap((c) => (c.op === "add" && !earlier.has(c.id) ? [c.id] : []));
  let added = 0;
  const placed = new Map<string, number>();
  changes.forEach((change, i) => {
    if (change.op === "add") {
      const id = newIds[added++];
      if (id) placed.set(id, i);
    } else if (change.op !== "remove") {
      placed.set(change.widgetId, i);
    }
  });
  const items = overlay(stored, after);
  return overlaps(items, new Set(placed.keys())).map(({ id, other }) => {
    const { x, y, w, h } = other.grid;
    const title = (other.definition as { title?: string }).title ?? "";
    return {
      path: `changes.${placed.get(id)}.grid`,
      message: `overlaps ${other.id} "${title}" at grid ${x},${y} ${w}x${h}; tiles must not overlap: move or resize one of them (op move)`,
    };
  });
}

/**
 * A rejected proposal keeps none of its changes, including those without errors;
 * the model has to send them all again.
 */
// FEEDBACK(task2): after a rejection the model resent only the fixed widget and
// dropped the Cash flow resize that had passed. See tasks/task2/ai/27-feedback-breakdown-draws-nothing.md
function errorText(errors: readonly FieldError[], changes: number): string {
  const again =
    changes > 1
      ? `none of the ${changes} changes was kept, including the ones without errors. Fix these and call propose_changes again with all ${changes} changes`
      : "nothing was changed. Fix these and call propose_changes again";
  return `Rejected: ${again}:\n${errors.map((e) => `- ${e.path}: ${e.message}`).join("\n")}`;
}

/** What a prompt used, for its `assist_run` row; filled in as the rounds go. */
interface Tally {
  rounds: number;
  failed: number;
  promptTokens: number;
  completionTokens: number;
  cost: number | null;
}

/** A proposal that passed the checks; it stands unless the model revises it. */
interface Accepted {
  summary: string;
  draft: Draft;
}

/** The result of a prompt that ends on an accepted proposal, with its turn. */
function proposed(ctx: ToolContext, summary?: string): AssistResult {
  const accepted = ctx.accepted as Accepted;
  const reply = summary?.trim() || accepted.summary;
  return {
    outcome: "proposed",
    summary: reply,
    draft: accepted.draft,
    turn: {
      prompt: ctx.prompt,
      reply,
      changes: turnChanges(ctx.stored, ctx.base, accepted.draft),
    },
  };
}

async function loop(
  deps: AssistDeps,
  inference: Inference,
  request: AssistRequest,
  tally: Tally,
): Promise<AssistResult> {
  const sections = await deps.state.listSections();
  const section = sections.find((s) => s.id === request.sectionId);
  await checkSection(deps, request.sectionId);
  const widgets = await deps.state.listWidgets();
  const stored = inSection(widgets, request.sectionId);
  checkDraftTargets(stored, request.draft);
  // Removed widgets stay in the summary, marked, so the model can bring them back.
  const items = overlay(stored, request.draft);
  const elsewhere = widgets
    .filter((w) => w.sectionId !== request.sectionId)
    .map((widget) => ({
      widget,
      section: sections.find((s) => s.id === widget.sectionId)?.title ?? "",
    }));
  // ADR 0025: the model sees w1, w2, … for saved widgets, in the order the summary
  // lists them (by id, so a move does not renumber); drafted ones keep draft-N.
  const ids = shortIds([
    ...items.filter((i) => i.mark !== "added").map((i) => i.id),
    ...elsewhere.map((e) => e.widget.id),
  ]);
  const messages = (await firstMessages(deps, request, section?.title ?? "", items, elsewhere)).map(
    (m, i) =>
      i === 0 || m.role === "tool" || !m.content ? m : { ...m, content: ids.shorten(m.content) },
  );
  const system = messages[0];
  const user = messages.at(-1);
  log.info({
    event: "assist.request",
    model: inference.model,
    sectionId: request.sectionId,
    widgetId: request.widgetId,
    prompt: request.prompt,
    draftChanges: request.draft.length,
    turns: request.turns?.length ?? 0,
    range: request.range,
    // The system prompt is rebuilt from the code and the cache, so its hash tells
    // which one was used without repeating it on every request (ADR 0022).
    systemPrompt: {
      sha256: createHash("sha256")
        .update(system?.content ?? "")
        .digest("hex")
        .slice(0, 16),
      chars: system?.content?.length ?? 0,
    },
    ids: ids.mapping,
    message: user?.content,
  });
  const signal = AbortSignal.timeout(LIMITS.ms);
  const ctx: ToolContext = {
    deps,
    stored,
    readable: [
      ...items.map((item) => readable(item, stored)),
      ...elsewhere.map(({ widget }) => ({
        id: widget.id,
        definition: widget.definition,
        grid: widget.grid,
      })),
    ],
    base: request.draft,
    prompt: request.prompt,
    range: request.range,
    accepted: null,
  };
  let lastErrors: FieldError[] = [];

  for (let round = 1; round <= LIMITS.rounds; round++) {
    tally.rounds = round;
    const started = performance.now();
    const reply: Completion | null = await inference
      .complete({ messages, tools: TOOLS, signal })
      // Caught: recovers — a timeout or a provider error after a good proposal keeps that
      // proposal; anything else is rethrown to the global handler.
      .catch((error: unknown) => {
        if (ctx.accepted && error instanceof UnavailableError) {
          log.warn({ event: "assist.cut_short", round, reason: error.message });
          return null;
        }
        throw error;
      });
    if (!reply) return proposed(ctx);
    tally.promptTokens += reply.usage?.promptTokens ?? 0;
    tally.completionTokens += reply.usage?.completionTokens ?? 0;
    if (reply.usage?.cost !== undefined) tally.cost = (tally.cost ?? 0) + reply.usage.cost;
    log.info({
      event: "assist.round",
      round,
      content: reply.content,
      reasoning: reply.reasoning,
      toolCalls: reply.toolCalls.map((c) => ({
        id: c.id,
        name: c.name,
        arguments: c.arguments,
        ...(c.invalid ? { invalid: c.invalid } : {}),
      })),
      promptTokens: reply.usage?.promptTokens,
      completionTokens: reply.usage?.completionTokens,
      cost: reply.usage?.cost,
      ms: Math.round(performance.now() - started),
    });
    if (reply.toolCalls.length === 0) {
      if (ctx.accepted) return proposed(ctx);
      const message = reply.content?.trim() || "The model gave no answer.";
      return {
        outcome: "answered",
        message,
        draft: request.draft,
        turn: { prompt: request.prompt, reply: message, changes: [] },
      };
    }
    messages.push({ role: "assistant", content: reply.content, toolCalls: reply.toolCalls });
    for (const call of reply.toolCalls) {
      const result = await runTool(ctx, { ...call, arguments: ids.resolve(call.arguments) });
      if ("finished" in result) return result.finished;
      // What the model sees, and what the log shows, uses its short ids.
      const text = /no widget "/.test(result.text)
        ? `${ids.shorten(result.text)}\nThe widget ids are ${ids.range}${ctx.stored.length < items.length ? " and the draft-N ids listed" : ""}.`
        : ids.shorten(result.text);
      log.info({
        event: "assist.tool_result",
        round,
        tool: call.name,
        callId: call.id,
        ...result,
        text,
      });
      if (result.rejected) {
        tally.failed += 1;
        lastErrors = result.rejected;
        if (tally.failed >= LIMITS.failedProposals) {
          if (ctx.accepted) return proposed(ctx);
          throw new ValidationError(
            `The model's changes failed the checks ${tally.failed} times`,
            lastErrors,
          );
        }
      }
      messages.push({ role: "tool", toolCallId: call.id, content: text });
    }
  }
  if (ctx.accepted) return proposed(ctx);
  throw new ValidationError(`The model did not finish in ${LIMITS.rounds} rounds`, lastErrors);
}

interface Readable {
  id: string;
  definition: unknown;
  grid: unknown;
  /** The stored version of a widget the draft replaced or removed (ADR 0023). */
  saved?: { definition: unknown; grid: unknown } | undefined;
}

function readable(item: DraftItem, stored: readonly StoredWidget[]): Readable {
  const saved = item.mark === "replaced" ? stored.find((w) => w.id === item.id) : undefined;
  return {
    id: item.id,
    definition: item.definition,
    grid: item.grid,
    // A removed widget is shown as saved already; say so rather than repeat it.
    ...(saved ? { saved: { definition: saved.definition, grid: saved.grid } } : {}),
  };
}

interface ToolContext {
  deps: AssistDeps;
  stored: readonly StoredWidget[];
  readable: readonly Readable[];
  /** The draft the prompt started from. */
  base: Draft;
  prompt: string;
  range: AssistRequest["range"];
  /** The latest proposal that passed; a further proposal refines it. */
  accepted: Accepted | null;
}

type ToolResult =
  | { text: string; rejected?: FieldError[] | undefined }
  | { finished: AssistResult };

async function runTool(ctx: ToolContext, call: ToolCall): Promise<ToolResult> {
  if (call.invalid) return { text: `The arguments were ${call.invalid}. Send JSON.` };
  if (call.name === "get_widget") {
    const id = (call.arguments as { id?: unknown } | undefined)?.id;
    const item = ctx.readable.find((i) => i.id === id);
    return {
      text: item
        ? JSON.stringify({
            id: item.id,
            definition: item.definition,
            grid: item.grid,
            ...(item.saved ? { saved: item.saved } : {}),
          })
        : `${unknownWidget(String(id), ctx.readable)}.`,
    };
  }
  if (call.name === "propose_changes") {
    const draft = ctx.accepted?.draft ?? ctx.base;
    const result = await tryProposal(ctx.deps, ctx.stored, draft, call.arguments);
    if ("errors" in result) {
      const changes = (call.arguments as { changes?: unknown } | undefined)?.changes;
      const count = Array.isArray(changes) ? changes.length : 0;
      return { text: errorText(result.errors, count), rejected: result.errors };
    }
    ctx.accepted = { summary: result.proposal.summary, draft: result.draft };
    const shown = changedWidgets(ctx.stored, draft, result.draft, result.proposal);
    // Removals and moves alone have no new rows to look at: done without another round.
    if (shown.length === 0) return { finished: proposed(ctx) };
    return { text: await samplesText(ctx.deps, shown, ctx.range) };
  }
  if (call.name === "finish") {
    if (!ctx.accepted) {
      return { text: "Nothing has been proposed yet: call propose_changes, or answer in text." };
    }
    const summary = (call.arguments as { summary?: unknown } | undefined)?.summary;
    return { finished: proposed(ctx, typeof summary === "string" ? summary : "") };
  }
  return {
    text: `There is no tool "${call.name}". Use get_widget, propose_changes or finish.`,
  };
}

/**
 * The widgets a proposal added or replaced, with the ids the draft now gives them.
 * For a replace, `dropped` lists the parts of the old definition the new one lost:
 * a model rewriting a widget for one request tends to leave out `follows` or
 * `interactions`, which nothing else would tell it.
 */
// FEEDBACK(task2): a replaced spending pie stopped following the cash-flow focus.
// See tasks/task2/ai/25-label-money-and-focus.md
function changedWidgets(
  stored: readonly StoredWidget[],
  before: Draft,
  after: Draft,
  proposal: Proposal,
): Array<{ id: string; mark: "added" | "changed"; definition: unknown; dropped: string[] }> {
  const earlier = new Set(before.flatMap((c) => (c.op === "add" ? [c.id] : [])));
  const added = after.filter((c) => c.op === "add" && !earlier.has(c.id));
  const previous = (id: string): unknown => {
    const drafted = before.find((c) => (c.op === "add" ? c.id : c.widgetId) === id);
    if (drafted && drafted.op !== "remove") return drafted.definition;
    return stored.find((w) => w.id === id)?.definition;
  };
  const keys = (definition: unknown) =>
    definition && typeof definition === "object" ? Object.keys(definition) : [];
  return [
    ...added.map((c) => ({
      id: c.op === "add" ? c.id : "",
      mark: "added" as const,
      definition: c.op === "add" ? c.definition : null,
      dropped: [],
    })),
    ...proposal.changes.flatMap((c) => {
      if (c.op !== "replace") return [];
      // Defaults filled in, like the stored definitions it is compared with.
      const kept = new Set(keys(WidgetDefinitionSchema.parse(c.definition)));
      const dropped = keys(previous(c.widgetId)).filter((key) => !kept.has(key));
      return [{ id: c.widgetId, mark: "changed" as const, definition: c.definition, dropped }];
    }),
  ];
}

const SAMPLE_EDGE = 5;

/** Long fractions cost tokens and tell the model nothing more. */
const compact = (row: Record<string, unknown>) =>
  JSON.stringify(row, (_key, value) =>
    typeof value === "number" && !Number.isInteger(value) ? Number(value.toPrecision(6)) : value,
  );

/**
 * D2 of ADR 0022: the rows each new or changed widget shows for the dashboard's
 * range, so the model can see an empty result or an absurd number and fix it. Only
 * the count and the first and last rows, to keep the reply short.
 */
async function samplesText(
  deps: AssistDeps,
  shown: ReturnType<typeof changedWidgets>,
  range: AssistRequest["range"],
): Promise<string> {
  const parts = await Promise.all(
    shown.map(async ({ id, mark, definition, dropped }) => {
      // It passed the checks, so it parses.
      const parsed = WidgetDefinitionSchema.parse(definition);
      const params = await sampleParams(deps, parsed, range);
      const lost =
        dropped.length > 0
          ? `\nThe old definition had ${dropped.join(", ")}, which this one leaves out; put ${dropped.length > 1 ? "them" : "it"} back unless the request asked to remove ${dropped.length > 1 ? "them" : "it"}.`
          : "";
      const head = `${id} "${parsed.title}" (${mark}), ${params.from} to ${params.to}:`;
      const result = await deps.cache.describe(parsed.query.sql, params);
      if ("error" in result) return `${head} the query failed: ${result.error}${lost}`;
      const { columns, rows } = result;
      const picked =
        rows.length <= SAMPLE_EDGE * 2
          ? rows.map(compact)
          : [
              ...rows.slice(0, SAMPLE_EDGE).map(compact),
              `… ${rows.length - SAMPLE_EDGE * 2} more rows …`,
              ...rows.slice(-SAMPLE_EDGE).map(compact),
            ];
      return (
        [`${head} ${rows.length} rows; columns ${columns.join(", ")}`, ...picked].join("\n") + lost
      );
    }),
  );
  return [
    "Accepted: the user now sees this as a preview. The rows each new or changed widget shows:",
    parts.join("\n\n"),
    "Check them against the request. An empty result, a column of nulls, a wrong sign or an absurd size (a percentage in the thousands) means a mistake: then call propose_changes with only the fixes, using the widget ids above. Otherwise call finish with a one or two sentence summary for the user.",
  ].join("\n\n");
}

/** UC8: one prompt; runs as its own process, caused by the request (ADR 0011). */
export async function assist(deps: AssistDeps, request: AssistRequest): Promise<AssistResult> {
  const inference = deps.inference;
  if (!inference) {
    throw new UnavailableError("The assistant is off: set AI_API_KEY and AI_MODEL");
  }
  const parent = currentProcess()?.processId;
  return runProcess(
    "assist",
    async () => {
      const startedAt = deps.clock.now().toISOString();
      const started = performance.now();
      const tally: Tally = {
        rounds: 0,
        failed: 0,
        promptTokens: 0,
        completionTokens: 0,
        cost: null,
      };
      // Caught: adds and rethrows — the run is recorded however the prompt ends; the
      // error is rethrown below, to the global handler.
      const settled = await loop(deps, inference, request, tally).then(
        (result) => ({ result, error: null }),
        (error: unknown) => ({ result: null, error }),
      );
      const { result, error } = settled;
      const run: AssistRun = {
        processId: currentProcess()?.processId ?? "",
        startedAt,
        durationMs: Math.round(performance.now() - started),
        model: inference.model,
        sectionId: request.sectionId,
        outcome: result ? result.outcome : error instanceof ValidationError ? "rejected" : "failed",
        rounds: tally.rounds,
        failedProposals: tally.failed,
        promptTokens: tally.promptTokens,
        completionTokens: tally.completionTokens,
        cost: tally.cost,
        errorCode: result ? null : error instanceof AppError ? error.code : "internal",
      };
      const { processId: _, ...counts } = run;
      log.info({ event: "assist.outcome", ...counts });
      // Caught: recovers — counting must not turn a good answer into an error; logged.
      await deps.state.recordAssistRun(run).catch((failure: unknown) => {
        log.warn({ event: "assist.record_failed", err: failure });
      });
      if (!result) throw error;
      return result;
    },
    { causedBy: parent ? [parent] : undefined },
  );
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
