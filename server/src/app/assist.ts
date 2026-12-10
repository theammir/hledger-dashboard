// UC8: the assistant (ADR 0020, amended by 0022 and 0023). One prompt runs a short
// tool loop: the model gets the draft's earlier turns, reads the section with the
// draft laid over it, may read single widgets (with their saved version when the
// draft changed them), and proposes changes, which are checked like the widget
// editor's and merged into the draft. A proposal that passes is answered with a
// sample of its rows; the model then calls finish or proposes fixes. Every turn is
// logged under the prompt's process id, and one assist_run row counts what it
// used. Nothing is saved until the draft is saved (app/drafts.ts). createAssistant()
// is built once over its ports, and every prompt opens its own object (ADR 0028).
import { createHash } from "node:crypto";
import type { Finding } from "../domain/checks/check.ts";
import {
  type AssistTurn,
  type Draft,
  type DraftItem,
  overlay,
  type Proposal,
  type StoredWidget,
  turnChanges,
  unknownWidget,
} from "../domain/draft.ts";
import { AppError, type FieldError, UnavailableError, ValidationError } from "../domain/errors.ts";
import type { AccountsConfig } from "../domain/roles.ts";
import { type Widget, WidgetDefinitionSchema } from "../domain/widget.ts";
import { currentProcess, runProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import type { ChatMessage, Completion, Inference, ToolCall, ToolSpec } from "../ports/inference.ts";
import type { AssistRun } from "../ports/state.ts";
import { shortIds } from "./assist-ids.ts";
import { systemPrompt } from "./assist-prompt.ts";
import { type Checks, type SampleBase, sampleParams } from "./checks.ts";
import { checkDraftTargets, inSection } from "./drafts.ts";
import type { Reference } from "./reference.ts";
import type { Sections } from "./sections.ts";

export const LIMITS = { rounds: 8, failedProposals: 3, ms: 90_000 };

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
    name: "get_example",
    description:
      "A tested widget definition for one chart kind from the guide's list, and the top-level keys of ECharts' reference for the parts it uses. Read it when unsure how to write a kind, or after a proposal of it was rejected.",
    parameters: {
      type: "object",
      properties: { kind: { type: "string" } },
      required: ["kind"],
    },
  },
  {
    name: "echarts_docs",
    description:
      'ECharts\' reference for one option path, e.g. "calendar.range", "series-heatmap.encode" or "visualMap-continuous": its full description, type, default and the keys under it.',
    parameters: {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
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
 * A rejected proposal keeps none of its changes, including those without errors;
 * the model has to send them all again.
 */
// FEEDBACK(task2): after a rejection the model resent only the fixed widget and
// dropped the Cash flow resize that had passed. See tasks/task2/ai/27-feedback-breakdown-draws-nothing.md
function errorText(findings: readonly Finding[], changes: number): string {
  const again =
    changes > 1
      ? `none of the ${changes} changes was kept, including the ones without errors. Fix these and call propose_changes again with all ${changes} changes`
      : "nothing was changed. Fix these and call propose_changes again";
  const line = (f: Finding) => `- ${f.path}: ${f.message}`;
  const rejected = findings.filter((f) => f.severity === "reject");
  const warned = findings.filter((f) => f.severity === "warn");
  return [
    `Rejected: ${again}:\n${rejected.map(line).join("\n")}`,
    ...(warned.length > 0 ? [`Also check:\n${warned.map(line).join("\n")}`] : []),
  ].join("\n");
}

/** Sent once when a reply has neither a tool call nor text. */
const EMPTY_REPLY =
  "Your reply had no tool call and no text. Call propose_changes (or another tool), or answer in text.";

/** What a prompt used, for its `assist_run` row; filled in as the rounds go. */
interface Tally {
  rounds: number;
  failed: number;
  /** Rejections by check id, over every failed proposal (ADR 0027). */
  rejected: Record<string, number>;
  promptTokens: number;
  completionTokens: number;
  cost: number | null;
}

/** A proposal that passed the checks; it stands unless the model revises it. */
interface Accepted {
  summary: string;
  draft: Draft;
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

type ToolResult = { text: string; rejected?: Finding[] | undefined } | { finished: AssistResult };

/** The widgets a proposal added or replaced, with the ids the draft now gives them. */
function changedWidgets(
  before: Draft,
  after: Draft,
  proposal: Proposal,
): Array<{ id: string; mark: "added" | "changed"; definition: unknown }> {
  const earlier = new Set(before.flatMap((c) => (c.op === "add" ? [c.id] : [])));
  return [
    ...after.flatMap((c) =>
      c.op === "add" && !earlier.has(c.id)
        ? [{ id: c.id, mark: "added" as const, definition: c.definition }]
        : [],
    ),
    ...proposal.changes.flatMap((c) =>
      c.op === "replace"
        ? [{ id: c.widgetId, mark: "changed" as const, definition: c.definition }]
        : [],
    ),
  ];
}

const SAMPLE_EDGE = 5;

/** Long fractions cost tokens and tell the model nothing more. */
const compact = (row: Record<string, unknown>) =>
  JSON.stringify(row, (_key, value) =>
    typeof value === "number" && !Number.isInteger(value) ? Number(value.toPrecision(6)) : value,
  );

/** UC8 over its ports, built only when a model is configured (ADR 0020, 0028). */
export function createAssistant(
  deps: Pick<Deps, "state" | "clock" | "cache"> & {
    inference: Inference;
    accounts: AccountsConfig;
    checks: Checks;
    sections: Sections;
    reference: Reference;
  },
) {
  const { state, clock, cache, inference, accounts, checks, sections, reference } = deps;

  // FEEDBACK(task2): the schema and account lists were SQL strings here, run through
  // cache.query, against ADR 0015. See tasks/task2/ai/38-feedback-catches-and-assistant-checks.md
  async function tablesText(): Promise<string> {
    const tables = await cache.columns();
    return tables
      .map(
        ({ table, columns }) => `${table}: ${columns.map((c) => `${c.name} ${c.type}`).join(", ")}`,
      )
      .join("\n");
  }

  /** One line per widget: enough to choose what to read with get_widget. */
  async function summaryLine(item: DraftItem, base: SampleBase): Promise<string> {
    const def = item.definition as LooseDefinition;
    // Saved widgets and draft entries have passed the schema already.
    const parsed = WidgetDefinitionSchema.safeParse(item.definition);
    const described = parsed.success
      ? await cache.describe(parsed.data.query.sql, sampleParams(base, parsed.data))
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

  async function firstMessages(opened: {
    request: AssistRequest;
    sectionTitle: string;
    items: DraftItem[];
    elsewhere: readonly { widget: Widget; section: string }[];
  }): Promise<ChatMessage[]> {
    const { request, sectionTitle, items, elsewhere } = opened;
    const settings = await state.getSettings();
    const accountNames = await cache.accounts();
    const base = await checks.sampleBase();
    const focus = request.widgetId ? items.find((i) => i.id === request.widgetId) : undefined;
    const lines = await Promise.all(items.map((item) => summaryLine(item, base)));
    return [
      {
        role: "system",
        content: systemPrompt({
          columns: await tablesText(),
          roles: Object.keys(accounts.roles),
          accounts: accountNames,
          commodities: (await cache.commodities()).map((c) => `${c.symbol} (${c.kind})`),
          mainCurrency: settings.mainCurrency,
          today: clock.today(),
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
   * D2 of ADR 0022: the rows each new or changed widget shows for the dashboard's
   * range, so the model can see an empty result or an absurd number and fix it. Only
   * the count and the first and last rows, to keep the reply short.
   */
  async function samplesText(
    shown: ReturnType<typeof changedWidgets>,
    range: AssistRequest["range"],
    findings: readonly Finding[],
  ): Promise<string> {
    const base = await checks.sampleBase(range);
    const parts = await Promise.all(
      shown.map(async ({ id, mark, definition }) => {
        // It passed the checks, so it parses.
        const parsed = WidgetDefinitionSchema.parse(definition);
        const params = sampleParams(base, parsed);
        const head = `${id} "${parsed.title}" (${mark}), ${params.from} to ${params.to}:`;
        const result = await cache.describe(parsed.query.sql, params);
        if ("error" in result) return `${head} the query failed: ${result.error}`;
        const { columns, rows } = result;
        const picked =
          rows.length <= SAMPLE_EDGE * 2
            ? rows.map(compact)
            : [
                ...rows.slice(0, SAMPLE_EDGE).map(compact),
                `… ${rows.length - SAMPLE_EDGE * 2} more rows …`,
                ...rows.slice(-SAMPLE_EDGE).map(compact),
              ];
        return [`${head} ${rows.length} rows; columns ${columns.join(", ")}`, ...picked].join("\n");
      }),
    );
    // Warnings of the checks (ADR 0027): a dropped `follows`, a variable nobody sets.
    const warned = findings.filter((f) => f.severity === "warn");
    return [
      "Accepted: the user now sees this as a preview. The rows each new or changed widget shows:",
      parts.join("\n\n"),
      ...(warned.length > 0
        ? [`Also check:\n${warned.map((f) => `- ${f.path}: ${f.message}`).join("\n")}`]
        : []),
      "Check them against the request. An empty result, a column of nulls, a wrong sign or an absurd size (a percentage in the thousands) means a mistake: then call propose_changes with only the fixes, using the widget ids above. Otherwise call finish with a one or two sentence summary for the user.",
    ].join("\n\n");
  }

  /**
   * One prompt as an object: the section with the draft laid over it, the other
   * sections' widgets, the short ids the model sees, the messages so far, and the
   * latest proposal that passed. Its tools are functions over that state.
   */
  async function openPrompt(request: AssistRequest) {
    const all = await state.listSections();
    const section = all.find((s) => s.id === request.sectionId);
    await sections.check(request.sectionId);
    const widgets = await state.listWidgets();
    const stored = inSection(widgets, request.sectionId);
    checkDraftTargets(stored, request.draft);
    // Removed widgets stay in the summary, marked, so the model can bring them back.
    const items = overlay(stored, request.draft);
    const elsewhere = widgets
      .filter((w) => w.sectionId !== request.sectionId)
      .map((widget) => ({
        widget,
        section: all.find((s) => s.id === widget.sectionId)?.title ?? "",
      }));
    // ADR 0025: the model sees w1, w2, … for saved widgets, in the order the summary
    // lists them (by id, so a move does not renumber); drafted ones keep draft-N.
    const ids = shortIds([
      ...items.filter((i) => i.mark !== "added").map((i) => i.id),
      ...elsewhere.map((e) => e.widget.id),
    ]);
    const messages = (
      await firstMessages({ request, sectionTitle: section?.title ?? "", items, elsewhere })
    ).map((m, i) =>
      i === 0 || m.role === "tool" || !m.content ? m : { ...m, content: ids.shorten(m.content) },
    );
    const readables: Readable[] = [
      ...items.map((item) => readable(item, stored)),
      ...elsewhere.map(({ widget }) => ({
        id: widget.id,
        definition: widget.definition,
        grid: widget.grid,
      })),
    ];
    /** The latest proposal that passed; a further proposal refines it. */
    let accepted: Accepted | null = null;

    /** The result of a prompt that ends on an accepted proposal, with its turn. */
    function proposed(summary?: string): AssistResult {
      const done = accepted as Accepted;
      const reply = summary?.trim() || done.summary;
      return {
        outcome: "proposed",
        summary: reply,
        draft: done.draft,
        turn: {
          prompt: request.prompt,
          reply,
          changes: turnChanges(stored, request.draft, done.draft),
        },
      };
    }

    async function runTool(call: ToolCall): Promise<ToolResult> {
      if (call.invalid) return { text: `The arguments were ${call.invalid}. Send JSON.` };
      if (call.name === "get_widget") {
        const id = (call.arguments as { id?: unknown } | undefined)?.id;
        const item = readables.find((i) => i.id === id);
        return {
          text: item
            ? JSON.stringify({
                id: item.id,
                definition: item.definition,
                grid: item.grid,
                ...(item.saved ? { saved: item.saved } : {}),
              })
            : `${unknownWidget(String(id), readables)}.`,
        };
      }
      if (call.name === "get_example") {
        const kind = (call.arguments as { kind?: unknown } | undefined)?.kind;
        return { text: reference.example(String(kind)) };
      }
      if (call.name === "echarts_docs") {
        const path = (call.arguments as { path?: unknown } | undefined)?.path;
        return { text: reference.lookup(String(path)) };
      }
      if (call.name === "propose_changes") {
        const draft = accepted?.draft ?? request.draft;
        const report = await checks.proposal(
          { sectionId: request.sectionId, stored, dashboard: widgets, draft },
          call.arguments,
        );
        if (!report.accepted) {
          const changes = (call.arguments as { changes?: unknown } | undefined)?.changes;
          const count = Array.isArray(changes) ? changes.length : 0;
          const kinds = reference.kindsIn(changes);
          const help =
            kinds.length > 0
              ? `\nTo see a ${kinds.join(" or ")} that passes, call get_example with ${kinds.map((k) => `"${k}"`).join(" or ")}; for one option key, echarts_docs.`
              : "";
          return {
            text: `${errorText(report.findings, count)}${help}`,
            rejected: report.findings.filter((f) => f.severity === "reject"),
          };
        }
        const { proposal, draft: next } = report.accepted;
        accepted = { summary: proposal.summary, draft: next };
        const shown = changedWidgets(draft, next, proposal);
        // Removals and moves alone have no new rows to look at: done without another round.
        if (shown.length === 0) return { finished: proposed() };
        return { text: await samplesText(shown, request.range, report.findings) };
      }
      if (call.name === "finish") {
        if (!accepted) {
          return {
            text: "Nothing has been proposed yet: call propose_changes, or answer in text.",
          };
        }
        const summary = (call.arguments as { summary?: unknown } | undefined)?.summary;
        return { finished: proposed(typeof summary === "string" ? summary : "") };
      }
      return {
        text: `There is no tool "${call.name}". Use ${TOOLS.map((t) => t.name).join(", ")}.`,
      };
    }

    return {
      stored,
      items,
      ids,
      messages,
      runTool,
      proposed,
      hasAccepted: () => accepted !== null,
    };
  }

  async function loop(request: AssistRequest, tally: Tally): Promise<AssistResult> {
    const prompt = await openPrompt(request);
    const { ids, messages } = prompt;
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
    let lastErrors: FieldError[] = [];
    let askedAgain = false;

    for (let round = 1; round <= LIMITS.rounds; round++) {
      tally.rounds = round;
      const started = performance.now();
      const reply: Completion | null = await inference
        .complete({ messages, tools: TOOLS, signal })
        // Caught: recovers — a timeout or a provider error after a good proposal keeps that
        // proposal; anything else is rethrown to the global handler.
        .catch((error: unknown) => {
          if (prompt.hasAccepted() && error instanceof UnavailableError) {
            log.warn({ event: "assist.cut_short", round, reason: error.message });
            return null;
          }
          throw error;
        });
      if (!reply) return prompt.proposed();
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
      // FEEDBACK(task2): gpt-oss ended a round with its reasoning ("Now propose
      // changes.") and no call or text, and the prompt ended with "The model gave no
      // answer". It is asked once more. See tasks/task2/ai/42-feedback-calendar-unreadable.md
      const empty = reply.toolCalls.length === 0 && !reply.content?.trim();
      if (empty && !prompt.hasAccepted() && !askedAgain) {
        askedAgain = true;
        messages.push({ role: "user", content: EMPTY_REPLY });
        continue;
      }
      if (reply.toolCalls.length === 0) {
        if (prompt.hasAccepted()) return prompt.proposed();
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
        const result = await prompt.runTool({ ...call, arguments: ids.resolve(call.arguments) });
        if ("finished" in result) return result.finished;
        // What the model sees, and what the log shows, uses its short ids.
        const text = /no widget "/.test(result.text)
          ? `${ids.shorten(result.text)}\nThe widget ids are ${ids.range}${prompt.stored.length < prompt.items.length ? " and the draft-N ids listed" : ""}.`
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
          for (const { check } of result.rejected) {
            tally.rejected[check] = (tally.rejected[check] ?? 0) + 1;
          }
          lastErrors = result.rejected.map(({ path, message, check }) => ({
            path,
            message,
            check,
          }));
          if (tally.failed >= LIMITS.failedProposals) {
            if (prompt.hasAccepted()) return prompt.proposed();
            throw new ValidationError(
              `The model's changes failed the checks ${tally.failed} times`,
              lastErrors,
            );
          }
        }
        messages.push({ role: "tool", toolCallId: call.id, content: text });
      }
    }
    if (prompt.hasAccepted()) return prompt.proposed();
    throw new ValidationError(`The model did not finish in ${LIMITS.rounds} rounds`, lastErrors);
  }

  /** UC8: one prompt; runs as its own process, caused by the request (ADR 0011). */
  async function ask(request: AssistRequest): Promise<AssistResult> {
    const parent = currentProcess()?.processId;
    return runProcess(
      "assist",
      async () => {
        const startedAt = clock.now().toISOString();
        const started = performance.now();
        const tally: Tally = {
          rounds: 0,
          failed: 0,
          rejected: {},
          promptTokens: 0,
          completionTokens: 0,
          cost: null,
        };
        // Caught: adds and rethrows — the run is recorded however the prompt ends; the
        // error is rethrown below, to the global handler.
        const settled = await loop(request, tally).then(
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
          outcome: result
            ? result.outcome
            : error instanceof ValidationError
              ? "rejected"
              : "failed",
          rounds: tally.rounds,
          failedProposals: tally.failed,
          rejectedChecks: tally.rejected,
          promptTokens: tally.promptTokens,
          completionTokens: tally.completionTokens,
          cost: tally.cost,
          errorCode: result ? null : error instanceof AppError ? error.code : "internal",
        };
        const { processId: _, ...counts } = run;
        log.info({ event: "assist.outcome", ...counts });
        // Caught: recovers — counting must not turn a good answer into an error; logged.
        await state.recordAssistRun(run).catch((failure: unknown) => {
          log.warn({ event: "assist.record_failed", err: failure });
        });
        if (!result) throw error;
        return result;
      },
      { causedBy: parent ? [parent] : undefined },
    );
  }

  return { model: inference.model, ask };
}
export type Assistant = ReturnType<typeof createAssistant>;
