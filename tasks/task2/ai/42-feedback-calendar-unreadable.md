# Task 2 · 42 · Feedback: the calendar from the example is unreadable

The author's messages, verbatim (2026-12-10, the audit session of
[tasks/task2/ai/38-feedback-catches-and-assistant-checks.md](/tasks/task2/ai/38-feedback-catches-and-assistant-checks.md)),
after [ADR 0029](/adr/0029-assistant-reads-examples-and-echarts-docs.md) was implemented.

## 🧑 Human (author), 2026-12-10 23:18 UTC

> I asked it to add a calendar widget again and it didn't produce good results. Check if it's expected

The agent read both prompts in the server's log (`openai/gpt-oss-120b`). The first
called `get_example("calendar")` and copied the example unchanged into a 3-column
tile. It passed every check, but drawn at that size over the dashboard's two years
its cells are a few pixels wide, the month labels overlap, and days with one
transaction are drawn almost black, like days with none. The second prompt ("one
month at a time") ended with reasoning and neither a tool call nor text, which the
assistant took as its answer: "The model gave no answer." The agent proposed a
calendar example of one month with a visible scale, asking the model again once
when a reply is empty, and looking at every example at a small and a wide tile.

## 🧑 Human (author), 2026-12-10 23:20 UTC

> yes
