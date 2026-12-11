> 🤖 Drafted by AI from [tasks/task2/ai/38-feedback-catches-and-assistant-checks.md](/tasks/task2/ai/38-feedback-catches-and-assistant-checks.md);
> the eval's description edited from [tasks/task2/ai/40-feedback-eval-findings.md](/tasks/task2/ai/40-feedback-eval-findings.md); reviewed by the author.

# 0027. One check pipeline for widgets and drafts, with a server-side draw

- Status: accepted
- Date: 2026-12-10
- Assignment: task2

## Context

[ADR 0020](/adr/0020-ai-widget-assistant.md) says a change from the assistant goes
through "the same checks as one made in the widget editor". Since then, almost every
report of the assistant in use (traces 20 to 36 in `tasks/task2/ai/`) has added a
check, each in the file that was nearest at the time. A widget or a draft is now
checked in these places:

| Condition                                  | Checks today                                                                                                                         | Where                                                                                                                                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Widget editor saves                        | schema, misplaced keys, view strings, query runs, columns, rows, one drill-down level; warnings about followed variables nobody sets | `checked` and `warnings` in `server/src/app/widgets.ts`, `server/src/domain/widget.ts`                                                                                                         |
| Model proposes changes                     | proposal shape, then the same definition checks as a second copy; unknown ids; no-op replaces; overlap                               | `definitionProblems` in `server/src/app/widgets.ts`; `tryProposal`, `overlapErrors`, `withoutNoOps` in `server/src/app/assist.ts`; `mergeProposal`, `overlaps` in `server/src/domain/draft.ts` |
| Proposal accepted                          | keys the replace dropped (`follows`, `interactions`), sent with a sample of rows                                                     | `changedWidgets`, `samplesText` in `server/src/app/assist.ts`                                                                                                                                  |
| Draft is saved                             | targets, versions, `checked` per change; no overlap check                                                                            | `saveDraft` in `server/src/app/assist.ts`                                                                                                                                                      |
| Stored widget read, preview, preset seeded | schema only, on purpose (trace 21: a stricter read stopped the server)                                                               | `server/src/adapters/duckdb/state.ts`, `runPreviewQuery`, `seedPresets`                                                                                                                        |

What this costs:

- **Two copies drift.** `checked` throws and runs the query with `cache.query`;
  `definitionProblems` returns problems and uses `cache.describe`. A check added to
  one has to be added to the other.
- **One stage at a time.** Both stop at the first stage that fails: a misplaced key
  hides a broken query until the next round. Each round is a paid model call, and
  cheap models drift further with every round.
- **Advice reaches only one audience.** The editor hears about followed variables
  nobody sets; the model does not. The model hears about dropped keys; the editor
  does not.
- **No record of which check failed.** Nothing counts which checks a given model
  fails, which is what decides what to add to the instructions next.

There is a deeper problem. Every check was written after the author saw a failure on
a widget of their own: a bar without axes, `series` outside `view.echarts`, text on a
value axis. ECharts can do much more than these widgets use, and the author plans to
use cheaper, less predictable models. A failure in a chart type nobody has tried
passes every check, and is found only when the author looks at the tile. The browser
does see it (ECharts throws, or the tile stays blank), but neither the server nor the
model hears about it.

A probe with ECharts 6 in Node, drawing to SVG on the server with no browser, caught
four of five known failures without a rule for any of them: a bar series without
axes throws `xAxis "0" not found`; `series` outside `view.echarts` and an unknown
series type draw no shapes, and the latter also logs `Unknown series`; names on a
value axis leave the bar series with no finite value. The fifth, a pie reading
columns that do not exist, is already caught by the generic column check.

## Decision Drivers

- A failure nobody has seen yet is still caught, in chart types nobody has tried.
- When the cause is known, the model gets a precise fix, not only "it failed".
- A new check is written once, in one place, and applies to every condition it
  belongs to without editing the callers.
- The same input gets the same verdict in the editor, in a proposal and at Save,
  unless a condition deliberately differs.
- The model gets every problem it can fix in one reply.
- Stored widgets stay readable: reading uses the schema only (trace 21).
- Which checks fail, and for which model, can be counted.
- Failures in ECharts features the author has not used are found by a deliberate run,
  not when the author first asks for such a chart.

## Considered Options

### Option A: Merge the two copies only

`checked` becomes `definitionProblems` plus a throw. Draft-level checks stay where
they are.

- Pro: small; removes the drift between the two copies.
- Con: the draft checks, the advice and the stage order stay spread over three
  files; nothing is counted; nothing new is caught.

### Option B: A registry of named checks, run by one pipeline

Each check is an entry with an id (`pie.repeated-name`, `draft.overlap`), the stage it
needs, a severity for each condition, and a function returning findings. One runner
runs the stages in order and returns a report the caller turns into its own answer.

- Pro: one place to add a check; the id makes it countable and testable.
- Con: still catches only failures someone has already seen and written a rule for.

### Option C: Option B, plus a draw on the server that needs no rule per failure

As B, with one more stage: the widget is drawn on the server the way the browser
draws it, and a failure to draw is rejected whatever its cause. Named checks run
before the draw and explain the failures they know.

- Pro: catches failures in chart types and options nobody has tried, with ECharts'
  own error message.
- Pro: named checks become optional explanations: a missing rule costs a less precise
  message, not a broken tile.
- Con: the server depends on ECharts, and the code that turns a definition and rows
  into an ECharts option moves from `web/` to a place both import.
- Con: one more step per widget in every proposal and save.
- Con: the server draws without the browser's size, fonts or clicks, so a failure
  that depends on them (the focus band of trace 37) is still missed.

### Option D: Put the checks into the zod schema

- Pro: one schema is the whole truth.
- Con: the schema also reads stored widgets; a new rule there made old widgets
  unreadable and stopped the server (trace 21).
- Con: row, drill-down and draw checks run queries or render, which do not belong in a
  schema.

### Option E: Show the drawn chart to a model and ask whether it fits the request

- Pro: could catch charts that draw but are wrong: crowded labels, a misleading scale.
- Con: needs a model that reads images, costs a call per widget, and its verdict
  varies between runs. Not a check that gives the same verdict twice.

## Decision

Chosen: **Option C**. It is the only option that catches failures nobody has seen,
which is what cheaper models and untried ECharts options will produce, and it keeps
the named checks for what they do best: telling the model exactly what to change.
Option E is left for later.

**Stages**, in order. A widget goes on to the next stage only when nothing in the
current one rejected it, since the next stage needs what this one produced; every
check of a stage runs, and every widget of a proposal is checked.

1. `input`: the raw JSON before parsing: the proposal's shape, unknown or misplaced
   keys.
2. `definition`: the parsed definition: view strings and formatters, variables set
   and followed.
3. `rows`: the definition with its rows for the sample range: the query runs, the
   columns it reads exist, names repeat in a pie, a drill-down condition is always
   false.
4. `drill`: the rows of one level down.
5. `draw`: the widget drawn on the server, at its tile's size, with the rows of
   stage 3. Rejected when drawing throws, when ECharts reports an error, when nothing
   is drawn, or when a series has rows but no finite value to draw. The finding
   carries ECharts' own message. A repeated widget is drawn once, for its first
   value.
6. `draft`: the section as the draft would leave it: unknown ids, overlap, a replace
   that changes nothing, keys a replace dropped, variables followed but never set.

Named checks that explain a draw failure (no axes, text on a value axis) run in stage
2 or 3, so when they match the model gets their fix and the draw is not reached.
When none matches, the draw's generic finding is what the model gets.

**Conditions** and severities. A check names, for each condition, whether it
rejects or warns, or does not run there:

- `editor`: the widget editor saves. Rejections fail the save with `Validation`;
  warnings are returned with the saved widget, as now.
- `proposal`: the model calls `propose_changes`. Rejections and warnings go back to
  the model in one reply; warnings do not fail the proposal.
- `save`: a draft is saved. Rejections fail the whole save, as now.
- Reading, the preview and presets keep the schema only and are outside the pipeline.

**Placement.**

- Checks without I/O live in `server/src/domain/checks/`, one file per area.
- The runner, which runs queries and draws, lives in `server/src/app/checks.ts`. The
  draw itself is an adapter behind a port (`ports/draw.ts`, `adapters/echarts/`),
  like every other library with its own runtime.
- `buildOption` and the formatters move from `web/src/lib/widget/` to
  `server/src/view/`, exported to the web like `./widget` is now, so the server draws
  exactly what the browser draws. They have no browser dependencies.
- `checked`, `definitionProblems`, `warnings`, `overlapErrors`, `withoutNoOps` and
  the dropped-key part of `changedWidgets` move into checks or into the runner.

**Counting.** Each finding carries its check id. The assistant's log lists the ids of
each rejection, and `assist_run` gets one more column: the number of rejections per
check id for that prompt. A draw failure that no named check explained is counted
under its generic id (`draw.threw`, `draw.nothing-drawn`, …) and logged with
ECharts' message, so frequent ones show which named check or line in the guide to
write next. This changes
[ADR 0022](/adr/0022-assistant-traces-usage-and-result-feedback.md) by one column.

**A request set, and a script that runs it.** The pipeline only sees what models
send it. To see failures before the author asks for such a chart, a fixed set of
requests is run through it on purpose:

- `server/evals/requests.json` lists requests, each naming the ECharts feature it
  exercises: heatmap, calendar, sankey, treemap, two y axes, `markLine`,
  `dataZoom`, `visualMap`, a drill-down, a repeated widget, and the presets' kinds.
- `pnpm eval` (`server/evals/run.ts`) runs each request through the assistant's own
  loop (`server/src/app/assist.ts`), with all its tools, against the test journal
  and the presets in memory. Runs compare with each other, no personal data goes to
  a provider, and nothing is saved: a prompt only drafts. The assistant's own limit
  of failed proposals applies, and the results are read from the run's `assist_run`
  record.
- The model is reached in one of two ways, both as an `Inference` adapter under
  that loop:
  - `--via seat` (the default for now): Claude Haiku from the author's Anthropic seat,
    through `jcode run`, the way the trace review in `.agents/skills/ai-trace/` uses
    it. It runs outside the repository, so it sees only what the real model sees, not
    the source. `jcode run` cannot take our tools, so each round sends the turns so
    far as text, and the model answers with a line `CALL <tool>` and the tool's
    arguments as JSON (`server/evals/seat-inference.ts`).
  - `--via assistant`: the model in `AI_MODEL`, `AI_API_KEY` and `AI_BASE_URL`,
    through the same adapter the dashboard uses. This is for comparing the
    candidate models the dashboard will use, on the same requests and journal.
- The script prints, and writes as JSON lines to `DATA_DIR/evals/`, per request: the
  model, the outcome, whether the draft uses the feature asked for, the check ids of
  every rejection, the rounds, and the cost when the route reports one.
- It is run by hand, never in hooks or CI: it calls a model and takes minutes.

A failure the run finds is handled like one the author reports: a line in the guide,
an example, or a named check, with the request kept in the set as its test.

## Consequences

- Positive: a widget that would draw nothing is rejected before anyone sees it, in
  chart types the guide has never mentioned.
- Positive: a failure seen with a cheap model becomes one new entry and one test
  case; every condition picks it up.
- Positive: `assist_run` answers "which mistakes does this model make most", which
  decides what the instructions should say next.
- Positive: the editor and the model get the same advice; the model sees all of a
  stage's problems at once.
- Positive: the request set finds the failures of untried chart types first, and
  each fix keeps a request that shows it stays fixed.
- Negative / trade-off: the server depends on ECharts, and `buildOption` changes
  package. The web keeps the same code; it imports it from elsewhere.
- Negative / trade-off: a chart that draws but is wrong (a wrong formula, a crowded
  layout) still passes; the model's look at its sample rows (ADR 0022) is the only
  guard there.
- Negative / trade-off: a rejection in an early stage still hides later stages for
  that widget.
- Negative / trade-off: a run through the seat is Haiku, not the dashboard's model,
  and its tool calls come back as text: a malformed call may be the text format's
  fault, not the model's. It shows gaps in the guide and the checks, not how a
  candidate model will do; `--via assistant` is for that.
- Negative / trade-off: the eval runs on the test journal only, so it does not show
  failures that depend on the shape of the author's own journal.
- Follow-up: a table-driven test lists each check id with one input that trips it,
  starting with the cases from traces 20 to 36.
- Follow-up: the existing axis checks (`axisProblems`, `axisTypeProblems`) stay as
  explanations; new ones are added only when the counts show a generic draw failure
  that recurs.
