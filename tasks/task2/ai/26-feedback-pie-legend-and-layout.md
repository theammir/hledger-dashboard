# Task 2 · 26 · Feedback: legend dashes, a split pie, and widening into a neighbour

The author's message, verbatim (2026-12-09, jcode session), with a screenshot of the
assistant's preview of "Spending breakdown": money labels, a legend on the right whose
entries all read ": —", and a pie where "Housing", "Food" and "Fun" each appear as two
slices.

## 🧑 Human (author), 04:42 UTC

> Okay, so that's weird: i asked it to format the label values as money, which it now correctly did. I also asked it to add the list of the bars to the right, which it interpreted as using the legend, which is fine. but the labels of each bar in the legend are NaN. [image 1] the pie chart is in this weird state where the same sector is interrupted by a piece of another sector. I also asked it to widen the widget if needed, but now I realize that it doesn't really perceive if everything fits nicely? It did widen the widget, but it didn't realize that the widget on the left had to be shortened, because the row is only so wide. To be fair if i made this change on a widget, i shouldn't expect it to get access to the entire section. Maybe we need to give access to the entire section even if the change is scoped on 1 widget (though we need to discourage the llm from editing other widgets or adding new ones if the selected widget is the one to be changed). And we need to give it grid context, if not already. Am I down the right path?

## What the log showed (process `01a25916-1ff4-7b24-b9f8-a8e2bc0350e3`)

- The prompt was sent on the section, not on the widget.
- Legend: the model wrote `legend.formatter: "{b}: {@amount|money}"`. ECharts calls a
  legend formatter with the item's name only, so there was no row to read.
- Split slices: the query grouped by `(category, account)`, so a category came back in
  several rows. The sample of rows showed "Housing" twice; the model called it fine.
  Its `has_children` was false in every row, which silently turned the drill-down off.
- Layout: the model saw every widget's grid in the section summary. Widening from
  `x 8, w 4` to `w 6` failed the 12-column check, so it moved the pie to `x 6`, on top
  of "Cash flow" (`x 0, w 8`). Nothing checks for overlap.
