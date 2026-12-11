# Task 2 · 36 · Feedback: the new bar chart draws nothing

The author's message, verbatim (2026-12-09, jcode session), after the prompt "add a
horizontal bar chart to the right of the pie chart. shrink cash flow to fit it" on
"Spending breakdown", and a follow-up "i don't see anything in the bars widget".

## 🧑 Human (author), 06:03 UTC

> i asked it to add a bar chart, everything's fine, but the bar chart is not working

## What the log shows

`01a25965-84c8-…` used the short ids and `move` as intended: Cash flow to `0,6 6x4`,
the pie to `6,6 4x4`, a new "Spending breakdown (bars)" at `10,6 2x4`. Its rows were
right. Its view was `series: [{type: "bar", encode: {x: "amount", y: "name"}}]` with
no `xAxis` or `yAxis`. ECharts throws `xAxis "0" not found` for a bar series without
axes, so the tile drew nothing. The follow-up `01a25966-276c-…` saw the same right
rows and changed only the label, since nothing told the model the chart could not
be drawn.
