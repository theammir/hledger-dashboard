> 🤖 Drafted by AI from [tasks/task2/ai/16-ai-assistant-input.md](/tasks/task2/ai/16-ai-assistant-input.md); reviewed by the author.

# 0020. An AI assistant that edits widgets through an OpenAI-compatible API

- Status: proposed
- Date: 2026-12-08
- Assignment: task2

## Context

The widget format of [ADR 0013](/adr/0013-widget-definition-sql-echarts.md) was
chosen partly so that an LLM could write widgets, and the spike in
[tasks/task2/ai/05-spike-widget-format.md](/tasks/task2/ai/05-spike-widget-format.md)
showed small models can. The author now wants this in task 2: each widget and each
section gets a button that opens a prompt ("add a chart of …", "remove this", "show
it weekly"), and the model adds, replaces or removes widgets in that section. The
user brings their own key (OpenRouter first, but any OpenAI-compatible API), and
picks quick, cheap models.

## Decision Drivers

- Bring your own key: one base URL, key and model in the environment; OpenRouter,
  OpenAI, a local Ollama or LM Studio must all work.
- Cheap models: the context stays small, and a malformed answer is caught and sent
  back for a fix instead of being saved.
- The model must not see more than it needs. Widget definitions, the cache schema
  and account names go to the provider; balances and transactions do not.
- A change goes through the same checks as one made in the widget editor (schema,
  section, dry run of the query), and is saved with `origin = 'llm'`.
- Few new dependencies and no framework, as in the rest of the server
  ([ADR 0010](/adr/0010-layers-and-dependency-injection.md)).

## Considered Options

### Provider access

#### Option A: Chat Completions over `fetch`, behind an `Inference` port

- Pro: `POST {base}/chat/completions` with `tools` is the one protocol every
  OpenAI-compatible provider implements; about 60 lines, no dependency.
- Pro: a scripted fake adapter tests the loop without a network.
- Con: we write the request and response types and the error mapping ourselves.

#### Option B: the Vercel AI SDK (`ai` with `@ai-sdk/openai-compatible`)

- Pro: tool loops (`maxSteps`) and zod-typed structured output are built in.
- Con: two dependencies and their abstractions for a loop of a few rounds; its
  structured output relies on `response_format` modes that cheap models and some
  providers do not support.

#### Option C: the `openai` package with a custom `baseURL`

- Pro: maintained types for the same protocol as option A.
- Con: a dependency that adds little over `fetch` for one endpoint; provider
  quirks (OpenRouter's extra fields) still need handling.

### The loop and the output

#### Option D: one call with the whole section and `response_format: json_schema`

- Pro: no loop.
- Con: every definition in the section is in the context; strict JSON schema mode
  is missing on many cheap models; a failed dry run means starting over.

#### Option E: a tool loop that ends with a call to `apply_changes`

The model gets a summary of the section (each widget's id, title, chart type,
grid, the columns its query returns) and two tools:

- `get_widget(id)` returns a full definition, so only the widgets the model needs
  enter the context;
- `apply_changes({summary, changes})` is the structured output: a list of
  `{op: "add", definition, grid?}`, `{op: "replace", widgetId, definition, grid?}`
  and `{op: "remove", widgetId}`. The server checks every change; if one fails, the
  errors go back as the tool result and the model tries again. If all pass, they are
  saved and the loop ends.

- Pro: tool calling is the most widely supported structured output among cheap
  models; one mechanism for exploring and answering.
- Pro: a failed check is a normal tool result, so the model can fix its own SQL.
- Con: a loop to bound (rounds, failed applies, time) and to log.

## Decision

Chosen: **Option A** and **Option E**, because the protocol is the one thing all
the providers share, and a terminal tool call is the structured output cheap
models handle best while letting the dry run correct them.

- **Configuration:** `AI_BASE_URL` (default `https://openrouter.ai/api/v1`),
  `AI_API_KEY`, `AI_MODEL`. Without a key and a model the assistant is off: the
  dashboard reports `assistant: false` and shows no buttons. The key never leaves
  the server.
- **Context:** a system prompt with a short guide to the widget format, the JSON
  schema generated from the zod schema in `server/src/domain/widget.ts`, the views
  widgets can query, and the account names and commodities; then the section
  summary, and the widget the prompt was opened on, if any.
- **Scope:** changes stay inside the section the prompt was opened from. A new
  widget without a `grid` goes under the section's last tile.
- **Apply:** all changes are checked before any is saved; they are then saved
  and the dashboard reloads. A widget edited by the user while the model worked
  fails with `Conflict`, as in the editor.
- **Limits:** at most 8 rounds, 3 failed `apply_changes` calls and 90 seconds,
  then the request fails with the model's last error. A reply without a tool call
  ends the loop and is shown to the user as the model's answer.
- **API:** `POST /api/assist {sectionId, widgetId?, prompt}` answers with the
  summary and the changed widget ids. One request, no job: cheap models answer in
  seconds.
- **Logging:** each request is a process of kind `assist`
  ([ADR 0011](/adr/0011-logging-and-process-tracing.md)); each round logs the
  tools called, token usage and time, not the prompt or the definitions.

## Consequences

- Positive: any OpenAI-compatible provider works with three environment variables.
- Positive: the model only adds widgets the editor would accept, and fixes its
  own failed queries.
- Negative: account names and widget definitions are sent to a third party chosen
  by the user.
- Negative: changes are saved without a preview; a wrong removal is undone by
  hand, or by a follow-up that keeps the previous definition.
- Negative: the guide in the system prompt repeats part of the "Widget format"
  section of [tasks/task2/domain.md](/tasks/task2/domain.md) and must be kept in step
  with it.
- Follow-up: the spec moves LLM-generated widgets from "Later" into task 2.
