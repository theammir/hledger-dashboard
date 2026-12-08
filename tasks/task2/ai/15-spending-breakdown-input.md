# Task 2 · 15 · Author's input on the spending breakdown

The author's messages, verbatim (2026-12-08, jcode session).

## 🧑 Human (author), 22:23 UTC

> Now, how difficult would it be to change the spending widget to also give a breakdown of expense accounts on the right side of the pie chart, at the current focus and depth level, sorted by most to least spent

The agent answered that it is a change to the widget definition only: the query's
rows already follow the focus and the drill-down depth and are sorted by amount, so
a horizontal bar series beside the pie can read the same rows. It asked whether the
bar labels should be raw numbers or money, which needs `$fmt:money` to work in
series labels.

## 🧑 Human (author), 22:25 UTC

> yes, make a money format for the bars and give me the updated definition
