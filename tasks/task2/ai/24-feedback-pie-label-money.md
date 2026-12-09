# Task 2 · 24 · Feedback: a money label on the pie shows dashes

The author's message, verbatim (2026-12-09, jcode session), after trying the
assistant with ADR 0022 in place.

## 🧑 Human (author), 04:16 UTC

> i tried asking to format label values as money. it replaced them with em dashes. Something we have to fix?

## What the log showed

The prompt ran as process `01a25903-7d3b-7ffa-8efd-9bb1859def1a` on the "Spending
breakdown" pie. The model set the series `label.formatter` to `"$fmt:money"`, which the
widget format allows. Rendering the same option with ECharts showed that a pie calls a
label formatter with an empty `dimensionNames`, so the money formatter could not find
the `amount` column in the row and printed "—". Bars pass the names, which is the only
case the earlier test covered.
