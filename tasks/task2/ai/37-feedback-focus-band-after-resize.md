# Task 2 · 37 · Feedback: the focus band does not follow a resized Cash flow

The author's message, verbatim (2026-12-09, jcode session), after the assistant's
draft narrowed "Cash flow" to make room for the bar chart.

## 🧑 Human (author)

> it worked, but it looks like resizing the cash flow did not resize its focus bar widths and positions. can an agent fix it?

## What was found

Reproduced on a scratch instance by narrowing the Cash flow tile with a focus set:
the shaded band kept its old width and position, and after a redraw at the new
width it shrank to nothing. The band is a `markArea` on the first bar series, and
ECharts places a bar series' `markArea` at the category axis' ticks. When the axis
is too narrow for every label, ECharts thins the ticks out with the labels, so the
selected category may have no tick of its own; the thinning changes with the width.
With one tick per category (`axisTick.interval: 0`, set only while a row is shaded
and only when the widget does not set its own interval), the band covered its bar
at full width, after narrowing and after widening again.

It is a rendering bug in the dashboard, not something the widget definition or the
assistant controls.
