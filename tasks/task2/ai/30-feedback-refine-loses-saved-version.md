# Task 2 · 30 · Feedback: a refinement cannot undo an earlier step of the draft

The author's message, verbatim (2026-12-09, jcode session).

## 🧑 Human (author), 05:21 UTC

> i asked to add a bar chart of the spendings, then asked to shrink cash flow 2 units, and give each to breakdown widgets. and make bars horizontal. it made them horizontal for cash flow too. which i asked to undo, but refinement doens't have the context of how it was before.

The agent traced it in the logs: the model got only the section with the draft laid
over it, the replaced Cash flow was not marked as changed, `get_widget` returned
the draft version, and earlier prompts are not sent (ADR 0020). It offered three
fixes: show the saved version, send the draft's earlier prompts and replies, or a
per-widget Undo button in the draft bar.

## 🧑 Human (author), 05:24 UTC

> Fundamentally i think "Refine" has to be on top of the change, knowing about its context.

The agent drafted ADR 0023 from this.
