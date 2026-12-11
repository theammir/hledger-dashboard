# Task 2 · 41 · Audit: guiding the model for every kind of widget

The author's messages, verbatim (2026-12-10, the audit session of
[tasks/task2/ai/38-feedback-catches-and-assistant-checks.md](/tasks/task2/ai/38-feedback-catches-and-assistant-checks.md)).

## 🧑 Human (author), 2026-12-10 21:47 UTC

> i tried adding a widget but Echarts failed to draw the charts. shouldn't we catch all these?

The agent read the run from the server's log. The prompt was "add a calendar to the
right of the Journal widget with highlighted dates scaled by the number of
transactions", with `openai/gpt-oss-120b`. The draw had rejected two of its three
proposals with ECharts' own message, "Cannot read properties of undefined (reading
'slice')", so nothing broken was saved, but the model never learned what was
wrong. Replaying the last proposal through the checks found two mistakes:
`calendar.range: ["$from", "$to"]` (a query parameter, which the view does not fill)
and `encode {x, y}` on a calendar heatmap, which takes `{time, value}`. It proposed
a check for `$name` in the view, a calendar check for `encode`, and finding the
key that makes the draw throw by drawing again without each key.

## 🧑 Human (author), 2026-12-10 22:09 UTC

> i don't know if saying that calendar fails when the widget is itself a calendar really helps. i don't want to extend just the calendar checks, though it would help, i really want to guide the llm better for all kinds of widgets

The agent proposed general options: a catalog of tested examples per chart kind,
fetched with a `get_example` tool; draw feedback that finds the failing key and
checks `encode` against ECharts' own coordinate-system dimensions; ECharts' option
documentation on demand; and a description of what a successful draw produced.

## 🧑 Human (author), 2026-12-10 22:14 UTC

> get_example sounds interesting. showing the docs is also good, though we can reasonably expect that every kind of call will demand the docs for the chart first. where do we get the docs from?

The agent found the option reference that the ECharts website builds as JSON
(`option-outline.json`, and one `option.<part>.json` per component or series),
versioned in `apache/echarts-website`, Apache-2.0. A series' part is large (the
heatmap's is 1.2 MB), so the docs would be served by level. It suggested returning
the chart's top-level docs together with its example, to save a round.

## 🧑 Human (author), 2026-12-10 22:19 UTC

> don't we already include the schema for a widget? or the echarts data itself comes from model knowledge?

The agent answered: the prompt carries the JSON schema of the widget definition,
but `view.echarts` in it is any object, so everything inside the ECharts option
comes from the model's own knowledge and about ten lines of the guide. ECharts has
no JSON schema of its own; one generated from its TypeScript types would be too
large to send with every prompt.

## 🧑 Human (author), 2026-12-10 22:21 UTC

> ok, draft the adr

The agent drafted [ADR 0029](/adr/0029-assistant-reads-examples-and-echarts-docs.md):
tested examples per chart kind and ECharts' option reference from a pinned snapshot,
read through `get_example` and `echarts_docs`, and draw rejections that find the key
that failed.

## 🧑 Human (author), 2026-12-10 22:28 UTC

> it's not pretty but it'll have to do

The agent implemented ADR 0029. The guide told the model to call `get_example`
before writing any chart kind that no widget of the section shows.

## 🧑 Human (author), 2026-12-10 22:52 UTC

> Proposal: the first run encourages the model to try to define the widget from memory, so we save tokens in simpler cases.
