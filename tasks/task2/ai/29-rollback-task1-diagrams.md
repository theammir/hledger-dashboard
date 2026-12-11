# Task 2 · 29 · Author's input: roll back the task 1 diagrams

The author's message, verbatim (2026-12-09, jcode session). It concerns the change
made from [tasks/task2/ai/19-task1-diagrams-input.md](/tasks/task2/ai/19-task1-diagrams-input.md)
(commits `cb4d421` and `4a260c3`).

## 🧑 Human (author), 05:14 UTC

> i noticed that task2 defines its own diagrams, and i asked to update task1's with the changes. if that's the case, roll them back?

## What was done

Task 2 already draws sections, price sources, the sync runner, the assistant and its
model provider in [tasks/task2/diagrams/](/tasks/task2/diagrams/), so the redrawn task 1
diagrams duplicated them. The diagrams and `tasks/task1/spec.md` were restored to the
`task1-submitted` tag. The spec prose was updated only to match the redrawn diagrams,
so it was rolled back together with them. Both commits stay in history; the rollback
is a new commit.
