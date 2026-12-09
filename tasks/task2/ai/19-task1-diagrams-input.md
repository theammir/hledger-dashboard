# Task 2 · 19 · Author's input: bring the task 1 diagrams up to date

The author's message, verbatim (2026-12-09, jcode session), after ADR 0021 was
accepted.

## 🧑 Human (author), 00:02 UTC

> update task1's diagrams for the AI provider and other things we've implemented

The task 1 diagrams are the project-wide architecture picture linked from the
task 1 spec. The agent redrew them for what the code does now: dashboard sections,
price sources set in the Prices tab, the sync runner with webhook and polling, the
assistant and its model provider, and the current state tables. The LSP relay is
not built yet and is drawn as planned. The submitted versions stay under the
`task1-submitted` tag.

The agent pointed out that the prose of `tasks/task1/spec.md` no longer matched the
redrawn diagrams.

## 🧑 Human (author), 00:43 UTC

> update the spec as well, don't touch the defense.

The agent updated the components, data and scenarios prose of the task 1 spec to the
code as built. What task 1 delivered and its acceptance criteria are unchanged;
`tasks/task1/DEFENSE.md` is untouched.
