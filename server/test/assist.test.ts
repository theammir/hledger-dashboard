// The assistant (ADR 0020): the draft rules, the tool loop against a scripted
// model, saving a draft, the routes, and the OpenAI-compatible adapter's wire format.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createOpenAiCompatibleInference } from "../src/adapters/openai/inference.ts";
import { type AssistRequest, type AssistResult, LIMITS } from "../src/app/assist.ts";
import {
  type Draft,
  mergeProposal,
  overlay,
  type StoredWidget,
  turnChanges,
} from "../src/domain/draft.ts";
import { ConflictError, UnavailableError, ValidationError } from "../src/domain/errors.ts";
import type { Widget } from "../src/domain/widget.ts";
import type { Deps } from "../src/ports/deps.ts";
import type { ChatMessage, Completion, Inference, ToolCall } from "../src/ports/inference.ts";
import { createTestApp } from "./support/app.ts";
import { createTestDeps, testUseCases } from "./support/deps.ts";
import { captureLogs } from "./support/logs.ts";

let deps: Deps;
let cashflow: { id: string; widgets: Widget[] };
before(async () => {
  deps = await createTestDeps();
  const section = (await deps.state.listSections()).find((s) => s.title === "Cash flow");
  assert.ok(section);
  cashflow = {
    id: section.id,
    widgets: (await deps.state.listWidgets()).filter((w) => w.sectionId === section.id),
  };
});

/** The assistant over `d`, built the way main.ts builds it (ADR 0028); off without a model. */
async function assist(d: Deps, request: AssistRequest): Promise<AssistResult> {
  const { assistant } = testUseCases(d);
  if (!assistant) throw new UnavailableError("The assistant is off");
  return assistant.ask(request);
}
const saveDraft = (d: Deps, sectionId: string, draft: Draft) =>
  testUseCases(d).drafts.save(sectionId, draft);

/** A model that answers from a script and keeps every request it got. */
function scripted(steps: Array<(messages: readonly ChatMessage[]) => Completion>) {
  const seen: ChatMessage[][] = [];
  const inference: Inference = {
    model: "test/model",
    async complete({ messages }) {
      seen.push([...messages]);
      const step = steps[seen.length - 1];
      if (!step) throw new Error("the script ran out");
      return step(messages);
    },
  };
  return { inference, seen };
}

const call = (name: string, args: unknown, id = `c${Math.random()}`): ToolCall => ({
  id,
  name,
  arguments: args,
});
const tools = (...calls: ToolCall[]): Completion => ({ content: null, toolCalls: calls });

const bigNumber = {
  title: "Transactions",
  query: { sql: "SELECT count(*) AS txns FROM txn WHERE date BETWEEN $from AND $to" },
  view: { echarts: { graphic: [{ type: "text", style: { text: "{{last.txns}}" } }] } },
};
const grid = { x: 0, y: 0, w: 4, h: 3 };
const stored = (id: string, version = 1): StoredWidget => ({
  id,
  definition: { title: id },
  grid,
  version,
});

test("a proposal folds into the draft: drafted widgets are updated, not added twice", () => {
  const saved = [stored("w1"), stored("w2", 4)];
  const first = mergeProposal(
    saved,
    [],
    [
      { op: "add", definition: { title: "new" } },
      { op: "replace", widgetId: "w1", definition: { title: "w1 v2" } },
    ],
  );
  assert.ok("draft" in first);
  assert.deepEqual(
    first.draft.map((c) => [c.op, c.op === "add" ? c.id : c.widgetId]),
    [
      ["add", "draft-1"],
      ["replace", "w1"],
    ],
  );
  // The new widget goes under the others.
  assert.equal(first.draft[0]?.op === "add" && first.draft[0].grid.y, 3);

  const second = mergeProposal(saved, first.draft, [
    { op: "replace", widgetId: "draft-1", definition: { title: "new v2" } },
    { op: "remove", widgetId: "w1" },
    { op: "remove", widgetId: "w2" },
  ]);
  assert.ok("draft" in second);
  assert.deepEqual(
    overlay(saved, second.draft).map((i) => [
      i.id,
      i.mark,
      (i.definition as { title: string }).title,
    ]),
    [
      ["w1", "removed", "w1"],
      ["w2", "removed", "w2"],
      ["draft-1", "added", "new v2"],
    ],
  );
  // Removal keeps the version the draft was first based on.
  assert.deepEqual(
    second.draft.filter((c) => c.op === "remove").map((c) => c.op === "remove" && c.baseVersion),
    [1, 4],
  );
  const third = mergeProposal(saved, second.draft, [{ op: "remove", widgetId: "draft-1" }]);
  assert.ok("draft" in third);
  assert.equal(third.draft.length, 2);
});

test("a proposal naming an unknown widget is rejected per change", () => {
  const result = mergeProposal([stored("w1")], [], [{ op: "remove", widgetId: "nope" }]);
  assert.deepEqual(result, {
    errors: [{ path: "changes.0.widgetId", message: 'no widget "nope" in this section' }],
  });
  // A widget id copied with a digit wrong is answered with the one it meant.
  const id = "01a256eb-f905-7a03-acde-de3b3e5d887d";
  const typo = mergeProposal(
    [stored(id)],
    [],
    [{ op: "remove", widgetId: id.replace("3e5", "5e5") }],
  );
  assert.ok("errors" in typo);
  assert.match(String(typo.errors[0]?.message), new RegExp(`; did you mean ${id} "${id}"\\?$`));
});

test("ADR 0023: a turn reports the widgets it added, changed, removed or put back", () => {
  const saved = [stored("w1"), stored("w2"), stored("w3")];
  const before: Draft = [
    { op: "add", id: "draft-1", definition: { title: "new" }, grid },
    { op: "replace", widgetId: "w1", baseVersion: 1, definition: { title: "w1 v2" }, grid },
    { op: "add", id: "draft-2", definition: { title: "kept" }, grid },
  ];
  const after: Draft = [
    { op: "add", id: "draft-1", definition: { title: "new v2" }, grid },
    { op: "add", id: "draft-2", definition: { title: "kept" }, grid },
    { op: "remove", widgetId: "w2", baseVersion: 1 },
    { op: "add", id: "draft-3", definition: { title: "newer" }, grid },
  ];
  assert.deepEqual(turnChanges(saved, before, after), [
    { id: "draft-1", title: "new v2", op: "changed" },
    { id: "w2", title: "w2", op: "removed" },
    { id: "draft-3", title: "newer", op: "added" },
    { id: "w1", title: "w1", op: "put back" },
  ]);
});

test("UC8: the model reads a widget, fixes a rejected query, and the draft comes back unsaved", async () => {
  const target = cashflow.widgets[0];
  assert.ok(target);
  const { inference, seen } = scripted([
    () => tools(call("get_widget", { id: target.id })),
    () =>
      tools(
        call("propose_changes", {
          summary: "Added a count",
          changes: [{ op: "add", definition: { ...bigNumber, query: { sql: "SELECT nope" } } }],
        }),
      ),
    () =>
      tools(
        call("propose_changes", {
          summary: "Added a transaction count",
          changes: [{ op: "add", definition: bigNumber }],
        }),
      ),
    () => tools(call("finish", { summary: "" })),
  ]);
  const before = (await deps.state.listWidgets()).length;
  const logs = captureLogs();
  const result = await assist(
    { ...deps, inference },
    { sectionId: cashflow.id, prompt: "count my transactions", draft: [] },
  );
  logs.restore();

  assert.equal(result.outcome, "proposed");
  assert.equal(result.outcome === "proposed" && result.summary, "Added a transaction count");
  assert.deepEqual(
    result.draft.map((c) => c.op),
    ["add"],
  );
  assert.equal((await deps.state.listWidgets()).length, before, "nothing is saved");

  const [system, user] = seen[0] ?? [];
  assert.match(String(system?.content), /Expenses:/, "account names are in the prompt");
  assert.match(String(system?.content), /posting: .*account VARCHAR/);
  // ADR 0025: the model sees short ids, not the UUIDs.
  assert.match(String(user?.content), /^- w1: "/m);
  assert.doesNotMatch(String(user?.content), new RegExp(target.id));
  assert.doesNotMatch(String(user?.content), /SELECT/, "the summary leaves out the SQL");
  const widgetReply = seen[1]?.at(-1);
  assert.equal(widgetReply?.role, "tool");
  assert.match(String(widgetReply?.role === "tool" && widgetReply.content), /SELECT/);
  const rejection = seen[2]?.at(-1);
  assert.match(String(rejection?.role === "tool" && rejection.content), /Rejected/);

  const rounds = logs.lines.filter((l) => l.event === "assist.round");
  assert.equal(rounds.length, 4);
  assert.ok(rounds.every((l) => l.kind === "assist"));
});

test("UC8: a follow-up prompt sees the draft as the section, and can replace a drafted widget", async () => {
  // Below the fixture's tiles: a replace of it must not overlap them (ADR 0024).
  const draft: Draft = [
    { op: "add", id: "draft-1", definition: bigNumber, grid: { ...grid, y: 20 } },
  ];
  const { inference, seen } = scripted([
    () =>
      tools(
        call("propose_changes", {
          summary: "Renamed",
          changes: [
            { op: "replace", widgetId: "draft-1", definition: { ...bigNumber, title: "Count" } },
          ],
        }),
      ),
    () => tools(call("finish", { summary: "Renamed it" })),
  ]);
  const result = await assist(
    { ...deps, inference },
    { sectionId: cashflow.id, prompt: "call it Count", draft },
  );
  assert.match(String(seen[0]?.[1]?.content), /draft-1 \(new in this draft\): "Transactions"/);
  assert.equal(result.draft.length, 1);
  const change = result.draft[0];
  assert.equal(change?.op === "add" && change.definition.title, "Count");
});

// FEEDBACK(task2): "return the cash flow view to how it was" failed: the model saw
// only the draft. See tasks/task2/ai/30-feedback-refine-loses-saved-version.md
test("UC8 (ADR 0023): a refinement gets the earlier turns and the saved version, and can put a widget back", async () => {
  const target = cashflow.widgets[0];
  assert.ok(target);
  const turned = { ...target.definition, title: "Turned" };
  const draft: Draft = [
    { op: "add", id: "draft-1", definition: bigNumber, grid: { ...grid, y: 20 } },
    {
      op: "replace",
      widgetId: target.id,
      baseVersion: target.version,
      definition: turned,
      grid: target.grid,
    },
  ];
  const turns = [
    {
      prompt: "add a count and turn the bars",
      reply: "Added a count and turned the bars",
      changes: [
        { id: "draft-1", title: "Transactions", op: "added" as const },
        { id: target.id, title: "Turned", op: "changed" as const },
      ],
    },
  ];
  let saved: { definition: unknown; grid: unknown } | undefined;
  const { inference, seen } = scripted([
    () => tools(call("get_widget", { id: target.id })),
    (messages) => {
      const reply = messages.at(-1);
      saved = JSON.parse(String(reply?.role === "tool" && reply.content)).saved;
      return tools(
        call("propose_changes", {
          summary: "Put it back",
          changes: [{ op: "replace", widgetId: target.id, ...(saved as object) }],
        }),
      );
    },
    () => tools(call("finish", { summary: "Put the chart back as it was" })),
  ]);
  const logs = captureLogs();
  const result = await assist(
    { ...deps, inference },
    { sectionId: cashflow.id, prompt: "return it to how it was", draft, turns },
  );
  logs.restore();

  const first = seen[0] ?? [];
  assert.deepEqual(
    first.map((m) => m.role),
    ["system", "user", "assistant", "user"],
    "the earlier turn comes before the section",
  );
  assert.equal(first[1]?.content, "add a count and turn the bars");
  assert.match(String(first[2]?.content), /changed .* "Turned"/);
  assert.match(String(first[3]?.content), /\(changed in this draft\): "Turned"/);
  assert.deepEqual(saved, { definition: target.definition, grid: target.grid });

  assert.equal(result.outcome, "proposed");
  assert.deepEqual(
    result.draft.map((c) => c.op),
    ["add"],
    "a replace equal to the saved widget leaves the draft",
  );
  assert.deepEqual(result.turn, {
    prompt: "return it to how it was",
    reply: "Put the chart back as it was",
    changes: [{ id: target.id, title: target.definition.title, op: "put back" }],
  });
  const request = logs.lines.find((l) => l.event === "assist.request");
  assert.equal(request?.turns, 1);
});

test("UC8: a text reply ends the loop; repeated rejections and missing config fail", async () => {
  const answer = scripted([() => ({ content: "Which account?", toolCalls: [] })]);
  const result = await assist(
    { ...deps, inference: answer.inference },
    { sectionId: cashflow.id, prompt: "chart it", draft: [] },
  );
  assert.deepEqual(result, {
    outcome: "answered",
    message: "Which account?",
    draft: [],
    turn: { prompt: "chart it", reply: "Which account?", changes: [] },
  });

  // An empty reply (reasoning only) is asked again once, then taken as the answer.
  const silent = scripted([
    () => ({ content: null, toolCalls: [] }),
    () => ({ content: "Which month?", toolCalls: [] }),
  ]);
  const asked = await assist(
    { ...deps, inference: silent.inference },
    { sectionId: cashflow.id, prompt: "chart it", draft: [] },
  );
  assert.equal(asked.outcome === "answered" && asked.message, "Which month?");
  assert.match(String(silent.seen[1]?.at(-1)?.content), /no tool call and no text/);
  const mute = scripted([
    () => ({ content: "", toolCalls: [] }),
    () => ({ content: " ", toolCalls: [] }),
  ]);
  const nothing = await assist(
    { ...deps, inference: mute.inference },
    { sectionId: cashflow.id, prompt: "chart it", draft: [] },
  );
  assert.equal(nothing.outcome === "answered" && nothing.message, "The model gave no answer.");

  const bad = () =>
    tools(call("propose_changes", { summary: "x", changes: [{ op: "remove", widgetId: "nope" }] }));
  const stubborn = scripted(Array.from({ length: LIMITS.failedProposals }, () => bad));
  await assert.rejects(
    assist(
      { ...deps, inference: stubborn.inference },
      { sectionId: cashflow.id, prompt: "x", draft: [] },
    ),
    ValidationError,
  );
  const [failedRun] = await deps.state.assistRuns(1);
  assert.equal(failedRun?.outcome, "rejected");
  assert.equal(failedRun?.errorCode, "validation");
  assert.equal(failedRun?.failedProposals, LIMITS.failedProposals);
  // ADR 0027: which checks rejected the model, counted per prompt.
  assert.deepEqual(failedRun?.rejectedChecks, {
    "draft.unknown-widget": LIMITS.failedProposals,
  });
  await assert.rejects(
    assist(deps, { sectionId: cashflow.id, prompt: "x", draft: [] }),
    UnavailableError,
  );
});

test("UC8: saving a draft writes every change, and a stale one writes nothing", async () => {
  const fresh = await createTestDeps();
  const section = (await fresh.state.listSections()).find((s) => s.title === "Cash flow");
  assert.ok(section);
  const [first, second] = (await fresh.state.listWidgets()).filter(
    (w) => w.sectionId === section.id,
  );
  assert.ok(first && second);
  const draft: Draft = [
    { op: "add", id: "draft-1", definition: bigNumber, grid: { ...grid, y: 9 } },
    {
      op: "replace",
      widgetId: first.id,
      baseVersion: first.version,
      definition: { ...first.definition, title: "Flow" },
      grid: first.grid,
    },
  ];

  await fresh.state.updateWidget(
    second.id,
    { sectionId: section.id, definition: second.definition, grid: second.grid },
    second.version,
  );
  const stale: Draft = [
    ...draft,
    { op: "remove", widgetId: second.id, baseVersion: second.version },
  ];
  const count = (await fresh.state.listWidgets()).length;
  await assert.rejects(saveDraft(fresh, section.id, stale), ConflictError);
  assert.equal((await fresh.state.listWidgets()).length, count, "nothing written");

  const saved = await saveDraft(fresh, section.id, draft);
  assert.equal(saved.added.length, 1);
  assert.deepEqual(saved.replaced, [first.id]);
  const widgets = await fresh.state.listWidgets();
  const added = widgets.find((w) => w.id === saved.added[0]);
  assert.equal(added?.origin, "llm");
  assert.equal(widgets.find((w) => w.id === first.id)?.definition.title, "Flow");
});

test("UC8 routes: the assistant flag, preview rows, a saved draft, and a 503 when off", async () => {
  const app = createTestApp(deps);
  const post = (path: string, body: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const dash = await (await app.request("/api/dashboard")).json();
  assert.equal(dash.assistant, null);

  const rows = await post("/api/widgets/preview/data", {
    definition: bigNumber,
    from: "2025-01-01",
    to: "2025-12-31",
  });
  assert.equal(rows.status, 200);
  assert.ok(((await rows.json()).rows[0]?.txns as number) > 0);

  const off = await post("/api/assist", { sectionId: cashflow.id, prompt: "x", draft: [] });
  assert.equal(off.status, 503);
  const badTurn = await post("/api/assist", {
    sectionId: cashflow.id,
    prompt: "x",
    draft: [],
    turns: [{ prompt: "y", reply: "z", changes: [{ id: "w", title: "t", op: "moved" }] }],
  });
  assert.equal(badTurn.status, 400, "turns are checked like the draft");

  const on = createTestApp({
    ...deps,
    inference: scripted([() => ({ content: "ok", toolCalls: [] })]).inference,
  });
  assert.deepEqual((await (await on.request("/api/dashboard")).json()).assistant, {
    model: "test/model",
  });

  const saved = await post(`/api/sections/${cashflow.id}/draft`, {
    changes: [{ op: "add", id: "draft-1", definition: bigNumber, grid }],
  });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).added.length, 1);
});

test("the adapter speaks Chat Completions with tools, and maps failures to Unavailable", async () => {
  const requests: Array<{ url: string; body: Record<string, unknown>; auth: string | null }> = [];
  const reply = (status: number, body: unknown): typeof fetch =>
    (async (url: string, init: RequestInit) => {
      requests.push({
        url,
        body: JSON.parse(String(init.body)),
        auth: new Headers(init.headers).get("authorization"),
      });
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;

  const ok = createOpenAiCompatibleInference({
    baseUrl: "https://example.test/v1/",
    apiKey: "k",
    model: "m",
    fetch: reply(200, {
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              {
                id: "a",
                type: "function",
                function: { name: "get_widget", arguments: '{"id":"w"}' },
              },
              { id: "b", type: "function", function: { name: "get_widget", arguments: "{oops" } },
            ],
            reasoning: "Read the widget first.",
          },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.00042 },
    }),
  });
  const result = await ok.complete({
    messages: [
      { role: "user", content: "hi" },
      { role: "assistant", content: null, toolCalls: [call("get_widget", { id: "w" }, "a")] },
      { role: "tool", toolCallId: "a", content: "{}" },
    ],
    tools: [{ name: "get_widget", description: "d", parameters: { type: "object" } }],
  });
  assert.equal(requests[0]?.url, "https://example.test/v1/chat/completions");
  assert.equal(requests[0]?.auth, "Bearer k");
  const sent = requests[0]?.body as { messages: Array<Record<string, unknown>>; tools: unknown[] };
  assert.equal(sent.messages[2]?.tool_call_id, "a");
  assert.deepEqual(sent.messages[1]?.tool_calls, [
    { id: "a", type: "function", function: { name: "get_widget", arguments: '{"id":"w"}' } },
  ]);
  assert.deepEqual(sent.tools[0], {
    type: "function",
    function: { name: "get_widget", description: "d", parameters: { type: "object" } },
  });
  assert.deepEqual(result.toolCalls[0]?.arguments, { id: "w" });
  assert.match(String(result.toolCalls[1]?.invalid), /not JSON/);
  assert.deepEqual(result.usage, { promptTokens: 10, completionTokens: 2, cost: 0.00042 });
  assert.equal(result.reasoning, "Read the widget first.");

  const failing = createOpenAiCompatibleInference({
    baseUrl: "https://example.test/v1",
    apiKey: "k",
    model: "m",
    fetch: reply(401, { error: { message: "No auth credentials found" } }),
  });
  await assert.rejects(
    failing.complete({ messages: [], tools: [] }),
    (e: unknown) => e instanceof UnavailableError && /401: No auth/.test(e.message),
  );
});

test("UC8: widgets of other sections are listed and readable, but cannot be changed", async () => {
  const widgets = await deps.state.listWidgets();
  const other = widgets.find((w) => w.sectionId !== cashflow.id);
  assert.ok(other);
  const { inference, seen } = scripted([
    () => tools(call("get_widget", { id: other.id })),
    () =>
      tools(
        call("propose_changes", {
          summary: "Changed another section",
          changes: [{ op: "remove", widgetId: other.id }],
        }),
      ),
    () =>
      tools(
        call("propose_changes", {
          summary: "Added a count",
          changes: [{ op: "add", definition: bigNumber }],
        }),
      ),
    () => tools(call("finish", { summary: "Added a count" })),
  ]);
  const result = await assist(
    { ...deps, inference },
    { sectionId: cashflow.id, prompt: "copy that", draft: [] },
  );
  assert.equal(result.outcome, "proposed");
  assert.match(String(seen[0]?.[1]?.content), /^- w\d+: ".*" in "/m);
  assert.doesNotMatch(String(seen[0]?.[1]?.content), new RegExp(other.id));
  const read = seen[1]?.at(-1);
  assert.match(String(read?.role === "tool" && read.content), /"definition"/);
  const rejected = seen[2]?.at(-1);
  assert.match(String(rejected?.role === "tool" && rejected.content), /in this section/);
});

test("ADR 0022: the model sees its rows, fixes the widget, and finish ends the turn; the prompt is logged and counted", async () => {
  const months = {
    title: "Months",
    query: { sql: "SELECT n, n * 1.234567891 AS value FROM range(25) t(n)" },
    view: { echarts: { graphic: [{ type: "text", style: { text: "{{last.value}}" } }] } },
  };
  const used = { promptTokens: 1000, completionTokens: 50, cost: 0.0005 };
  const { inference, seen } = scripted([
    () => ({
      ...tools(
        call("propose_changes", {
          summary: "Added months",
          changes: [{ op: "add", definition: months }],
        }),
      ),
      reasoning: "The user wants a count of months.",
      usage: used,
    }),
    () => ({
      ...tools(
        call("propose_changes", {
          summary: "Renamed",
          changes: [{ op: "replace", widgetId: "draft-1", definition: { ...months, title: "M" } }],
        }),
      ),
      usage: used,
    }),
    () => ({ ...tools(call("finish", { summary: "Added a chart of months." })), usage: used }),
  ]);
  const logs = captureLogs();
  const result = await assist(
    { ...deps, inference },
    {
      sectionId: cashflow.id,
      prompt: "months please",
      draft: [],
      range: { from: "2025-01-01", to: "2025-12-31" },
    },
  );
  logs.restore();

  assert.equal(result.outcome, "proposed");
  assert.equal(result.outcome === "proposed" && result.summary, "Added a chart of months.");
  assert.equal(result.draft.length, 1, "the fix refines the first proposal");
  const added = result.draft[0];
  assert.equal(added?.op === "add" && added.definition.title, "M");

  const sample = seen[1]?.at(-1);
  const text = String(sample?.role === "tool" && sample.content);
  assert.match(text, /^Accepted/);
  assert.match(
    text,
    /draft-1 "Months" \(added\), 2025-01-01 to 2025-12-31: 25 rows; columns n, value/,
  );
  assert.match(text, /\{"n":0,"value":0\}/, "the first rows");
  assert.match(text, /… 15 more rows …/);
  assert.match(text, /\{"n":24,"value":29\.6296\}/, "the last rows, rounded");
  assert.match(
    String((seen[2]?.at(-1) as { content?: string })?.content),
    /draft-1 "M" \(changed\)/,
  );

  const processId = logs.lines.find((l) => l.event === "assist.request")?.processId;
  assert.ok(processId);
  const mine = logs.lines.filter((l) => l.processId === processId);
  assert.deepEqual(
    mine.map((l) => l.event),
    [
      "assist.request",
      "assist.round",
      "assist.tool_result",
      "assist.round",
      "assist.tool_result",
      "assist.round",
      "assist.outcome",
    ],
  );
  const request = mine[0] as { prompt: string; systemPrompt: { sha256: string; chars: number } };
  assert.equal(request.prompt, "months please");
  assert.match(request.systemPrompt.sha256, /^[0-9a-f]{16}$/);
  assert.ok(request.systemPrompt.chars > 1000);
  const firstRound = mine[1] as { reasoning: string; toolCalls: Array<{ arguments: unknown }> };
  assert.equal(firstRound.reasoning, "The user wants a count of months.");
  assert.deepEqual(
    (firstRound.toolCalls[0]?.arguments as { changes?: unknown[] } | undefined)?.changes?.length,
    1,
    "tool calls are logged with their arguments",
  );
  assert.match(String((mine[2] as { text: string }).text), /25 rows/);

  const [run] = await deps.state.assistRuns(1);
  assert.equal(run?.processId, processId);
  assert.equal(run?.outcome, "proposed");
  assert.equal(run?.model, "test/model");
  assert.equal(run?.sectionId, cashflow.id);
  assert.equal(run?.rounds, 3);
  assert.equal(run?.failedProposals, 0);
  assert.equal(run?.promptTokens, 3000);
  assert.equal(run?.completionTokens, 150);
  assert.ok(Math.abs((run?.cost ?? 0) - 0.0015) < 1e-9);
});

test("ADR 0022: a proposal stands when the model stops early; removals end at once; finish needs a proposal", async () => {
  const early = scripted([
    () => tools(call("finish", { summary: "done" })),
    () =>
      tools(
        call("propose_changes", {
          summary: "Added a count",
          changes: [{ op: "add", definition: bigNumber }],
        }),
      ),
    () => {
      throw new UnavailableError("The model provider is unreachable: timed out");
    },
  ]);
  const cut = await assist(
    { ...deps, inference: early.inference },
    { sectionId: cashflow.id, prompt: "count", draft: [] },
  );
  assert.match(
    String((early.seen[1]?.at(-1) as { content?: string } | undefined)?.content),
    /Nothing has been proposed/,
  );
  assert.equal(cut.outcome, "proposed");
  assert.equal(cut.outcome === "proposed" && cut.summary, "Added a count");
  assert.equal(cut.draft.length, 1);

  const target = cashflow.widgets[0];
  assert.ok(target);
  const removal = scripted([
    () =>
      tools(
        call("propose_changes", {
          summary: "Removed it",
          changes: [{ op: "remove", widgetId: target.id }],
        }),
      ),
  ]);
  const removed = await assist(
    { ...deps, inference: removal.inference },
    { sectionId: cashflow.id, prompt: "remove it", draft: [] },
  );
  assert.equal(removal.seen.length, 1, "no rows to check, so no second round");
  assert.deepEqual(
    removed.draft.map((c) => c.op),
    ["remove"],
  );
});

test("a replace that leaves out parts of the old definition is pointed out to the model", async () => {
  const spending = cashflow.widgets.find((w) => w.definition.follows);
  assert.ok(spending, "a preset in Cash flow follows focus");
  const { follows: _, ...withoutFollows } = spending.definition;
  const { inference, seen } = scripted([
    () =>
      tools(
        call("propose_changes", {
          summary: "Relabelled",
          changes: [{ op: "replace", widgetId: spending.id, definition: withoutFollows }],
        }),
      ),
    () => tools(call("finish", { summary: "Relabelled" })),
  ]);
  await assist({ ...deps, inference }, { sectionId: cashflow.id, prompt: "relabel it", draft: [] });
  const reply = seen[1]?.at(-1);
  const text = String(reply?.role === "tool" && reply.content);
  assert.match(text, /changes\.0: the old definition had follows, which this one leaves out/);
  assert.doesNotMatch(text, /had .*window/, "defaults filled in by the schema are not reported");
});

test("ADR 0024: a move changes only the grid of a saved or drafted widget", () => {
  const saved = [stored("w1"), stored("w2")];
  const draft: Draft = [
    { op: "add", id: "draft-1", definition: { title: "new" }, grid },
    { op: "replace", widgetId: "w2", baseVersion: 1, definition: { title: "w2 v2" }, grid },
  ];
  const wide = { x: 0, y: 9, w: 12, h: 4 };
  const result = mergeProposal(saved, draft, [
    { op: "move", widgetId: "w1", grid: wide },
    { op: "move", widgetId: "draft-1", grid: wide },
    { op: "move", widgetId: "w2", grid: wide },
  ]);
  assert.ok("draft" in result);
  assert.deepEqual(
    overlay(saved, result.draft).map((i) => [
      i.id,
      (i.definition as { title: string }).title,
      i.grid.w,
    ]),
    [
      ["w1", "w1", 12],
      ["w2", "w2 v2", 12],
      ["draft-1", "new", 12],
    ],
    "the definition stays as the draft showed it",
  );
});

// FEEDBACK(task2): "shorten cash flow to fit" failed three times: a resize had to
// resend the whole definition. See tasks/task2/ai/32-feedback-resize-needs-whole-definition.md
test("UC8 (ADR 0024): a replace without a definition names move; overlap is rejected; a move makes room", async () => {
  // Fresh state: other tests save widgets into this section, which could overlap.
  const fresh = await createTestDeps();
  const section = (await fresh.state.listSections()).find((s) => s.title === "Cash flow");
  assert.ok(section);
  const [flow, spending] = (await fresh.state.listWidgets()).filter(
    (w) => w.sectionId === section.id,
  );
  assert.ok(flow && spending);
  // Cash flow is 0,0 12x4 in the fixture: a widget beside it needs it narrower.
  const beside = { x: 8, y: 0, w: 4, h: 4 };
  const { inference, seen } = scripted([
    () =>
      tools(
        call("propose_changes", {
          summary: "x",
          changes: [{ op: "replace", widgetId: flow.id, grid: { x: 0, y: 0, w: 8, h: 4 } }],
        }),
      ),
    () =>
      tools(
        call("propose_changes", {
          summary: "Added a count beside Cash flow",
          changes: [{ op: "add", definition: bigNumber, grid: beside }],
        }),
      ),
    () =>
      tools(
        call("propose_changes", {
          summary: "Added a count beside Cash flow and narrowed it",
          changes: [
            { op: "move", widgetId: flow.id, grid: { x: 0, y: 0, w: 8, h: 4 } },
            { op: "add", definition: bigNumber, grid: beside },
          ],
        }),
      ),
    () => tools(call("finish", { summary: "" })),
  ]);
  const result = await assist(
    { ...fresh, inference },
    { sectionId: section.id, prompt: "a count next to cash flow", draft: [] },
  );
  const reply = (round: number) => {
    const last = seen[round]?.at(-1);
    return String(last?.role === "tool" && last.content);
  };
  assert.match(
    reply(1),
    /changes\.0\.definition: a replace sends the whole definition; .*op: "move"/,
  );
  assert.match(reply(2), /changes\.0\.grid: overlaps w1 "Cash flow" at grid 0,0 12x4/);
  assert.doesNotMatch(reply(3), /Cash flow/, "a move shows no rows: its query did not change");

  assert.equal(result.outcome, "proposed");
  const moved = result.draft.find((c) => c.op === "replace");
  assert.equal(moved?.op === "replace" && moved.grid.w, 8);
  assert.deepEqual(moved?.op === "replace" && moved.definition, flow.definition);
  assert.deepEqual(
    result.turn.changes.map((c) => [c.title, c.op]),
    [
      ["Cash flow", "changed"],
      ["Transactions", "added"],
    ],
  );

  // A move on its own ends the prompt at once, like a removal.
  const only = scripted([
    () =>
      tools(
        call("propose_changes", {
          summary: "Shortened Spending",
          changes: [{ op: "move", widgetId: spending.id, grid: { ...spending.grid, h: 3 } }],
        }),
      ),
  ]);
  const shortened = await assist(
    { ...fresh, inference: only.inference },
    { sectionId: section.id, prompt: "make spending shorter", draft: [] },
  );
  assert.equal(only.seen.length, 1);
  assert.equal(shortened.outcome === "proposed" && shortened.summary, "Shortened Spending");
});

// FEEDBACK(task2): the model mistyped a widget UUID five times in one prompt.
// See tasks/task2/ai/34-feedback-mistyped-widget-id.md
test("UC8 (ADR 0025): the model sees and sends short ids; the draft and the log keep the real ones", async () => {
  const fresh = await createTestDeps();
  const section = (await fresh.state.listSections()).find((s) => s.title === "Cash flow");
  assert.ok(section);
  const [flow, spending] = (await fresh.state.listWidgets()).filter(
    (w) => w.sectionId === section.id,
  );
  assert.ok(flow && spending);
  const { inference, seen } = scripted([
    () => tools(call("get_widget", { id: "w99" })),
    () => tools(call("get_widget", { id: "w2" })),
    () =>
      tools(
        call("propose_changes", {
          summary: "Shortened Spending",
          changes: [{ op: "move", widgetId: "w2", grid: { ...spending.grid, h: 3 } }],
        }),
      ),
  ]);
  const logs = captureLogs();
  const result = await assist(
    { ...fresh, inference },
    { sectionId: section.id, widgetId: spending.id, prompt: "shorter", draft: [] },
  );
  logs.restore();

  const reply = (round: number) => {
    const last = seen[round]?.at(-1);
    return String(last?.role === "tool" && last.content);
  };
  const user = String(seen[0]?.at(-1)?.content);
  assert.match(user, /^- w1: "Cash flow"/m);
  assert.match(user, /^- w2: "Spending"/m);
  assert.match(user, /The request is about widget w2:/);
  assert.doesNotMatch(user, /[0-9a-f]{8}-[0-9a-f]{4}-/, "no UUID reaches the model");
  assert.match(reply(1), /no widget "w99"\.\nThe widget ids are w1–w\d+\./);
  assert.match(reply(2), /^\{"id":"w2","definition"/);

  assert.equal(result.outcome, "proposed");
  const moved = result.draft[0];
  assert.equal(moved?.op === "replace" && moved.widgetId, spending.id, "the draft has the real id");
  assert.deepEqual(result.turn.changes, [{ id: spending.id, title: "Spending", op: "changed" }]);
  const request = logs.lines.find((l) => l.event === "assist.request");
  assert.equal((request?.ids as Record<string, string> | undefined)?.w2, spending.id);
});
