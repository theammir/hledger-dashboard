# Task 2 · 39 · Audit: how use cases receive their dependencies

The author's messages, verbatim (2026-12-10, the audit session of
[tasks/task2/ai/38-feedback-catches-and-assistant-checks.md](/tasks/task2/ai/38-feedback-catches-and-assistant-checks.md)).

## 🧑 Human (author), 2026-12-10 17:05 UTC

> I guess the current state is fine. Audit the dependency management in the codebase. Passing them as a bunch of parameters into functions is a bad smell.

The agent found that `deps` is passed far below the use cases: 31 functions in
`server/src/app/` take it, 11 of them private helpers, and 12 different
`Pick<Deps, …>` lists describe the call tree below each function rather than the
function itself (adding `draw` for ADR 0027 changed every caller of the checks).
It also listed long positional parameter lists, the assistant's hand-built
`ToolContext`, config and a job trigger inside `Deps`, `deps.sync` set after
`deps` is built, and tests that mostly build the full deps anyway. It suggested
passing values to helpers within ADR 0010, and use cases built once over their
dependencies as an amendment.

## 🧑 Human (author), 2026-12-10 17:08 UTC

> Were we wrong in adr 0010?

The agent answered: partly. The layers, ports and wiring in `main.ts` held up; the
calling convention `fn(deps: Pick<Deps, …>, input)` came with the chosen option as
an example and was never weighed against closures built once over the
dependencies. The negative consequence the ADR named was the wrong one, its test
benefit was mostly unused, and nothing limited what `Deps` holds.

## 🧑 Human (author), 2026-12-10 17:10 UTC

> Yes, let's amend 0010

The agent drafted [ADR 0028](/adr/0028-use-cases-built-once-over-their-dependencies.md):
one factory per module of `app/`, closing over its dependencies; `Deps` holds
ports only; `http/` gets the use cases it calls.

## 🧑 Human (author), 2026-12-10 18:57 UTC

> i accept

ADR 0028 is accepted, and ADR 0010 becomes `accepted, amended by 0028`.
