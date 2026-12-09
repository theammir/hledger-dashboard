# Task 2 · 25 · Money inside a label, and the focus the pie lost

The author's message, verbatim (2026-12-09, jcode session), answering the offer in
[tasks/task2/ai/24-feedback-pie-label-money.md](/tasks/task2/ai/24-feedback-pie-label-money.md)
to support `{@amount|money}` in labels.

## 🧑 Human (author), 04:26 UTC

> I do want Housing: money, yes. Also, it seems like this breakdown ignores the current focus. Is the context aware of the concept and how it's communicated?

## What was found

- The saved "Spending breakdown" has no `follows`; the preset it was made from had
  `follows: {range: "focus"}`. An earlier assistant replace left it out, and nothing
  told the model.
- The prompt explained `focus` in one sentence and did not say which widgets should
  follow it, although `tasks/task2/domain.md` has that brief ("When to set and follow").
