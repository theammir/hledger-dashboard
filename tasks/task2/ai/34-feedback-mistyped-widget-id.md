# Task 2 · 34 · Feedback: three prompts, then the checks fail again

The author's message, verbatim (2026-12-09, jcode session), after three prompts in
one draft.

## 🧑 Human (author), 05:50 UTC

> what went wrong now?

## What the log shows

1. `01a25958-a8bb-…`, on the "Spending breakdown" widget: "make a horizontal bar
   chart of spendings to the right. shrink cash flow to fit it". The model turned
   the pie itself into a bar chart and shrank Cash flow with `move`. It passed.
2. `01a25959-7881-…`, on the section: "no, the pie chart must stay, and i want the
   bar chart to the right". The model took "the pie chart" for "Non-currency assets"
   (the only pie left in the draft) and answered that nothing needed changing.
3. `01a25959-e6e6-…`: "i want the spending breakdown pie chart intact, with the bar
   chart on the right". The model copied the widget id with one digit wrong
   (`…de3b5e5d887d` for `…de3b3e5d887d`) and kept it: two rejected proposals and
   three `get_widget` calls answered only "No widget". When it had the right id, its
   proposal put `interactions` inside `view`, the third rejection, which ends the
   prompt.

The agent answered unknown ids with the closest real one (`173f5d2`) and offered a
sturdier fix: short ids like `w1` for the model, translated on the server.

## 🧑 Human (author), 05:53 UTC

> yes, let's create an adr for this

The agent drafted ADR 0025 from this.
