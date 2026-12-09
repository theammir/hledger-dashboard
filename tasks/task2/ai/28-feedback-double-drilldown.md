# Task 2 · 28 · Feedback: the drill-down still descends twice

The author's message, verbatim (2026-12-09, jcode session). The earlier report is in
[tasks/task2/ai/22-feedback-drilldown-twice.md](/tasks/task2/ai/22-feedback-drilldown-twice.md).

## 🧑 Human (author), 05:05 UTC

> double drilldown is still bothering me, can you check?

## What was found

The saved "Spending breakdown" (v6) returns the right rows at each level when its
query is run on its own. A copy of it on a scratch instance showed "› Housing ›
Housing" after one click. The chart component created the ECharts instance on its
first draw, after loading ECharts; two draws starting before the load finished each
called `init` (which returns the same instance) and each added a click handler, so
every click pushed the value twice. The fix from turn 52 caught a separate problem
(a lower level reading the wrong part of the account name), which is why the double
step remained.
