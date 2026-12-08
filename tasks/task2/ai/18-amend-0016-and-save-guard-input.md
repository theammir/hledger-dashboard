# Task 2 · 18 · Author's input: amend ADR 0016, guard the commodity Save

The author's message, verbatim (2026-12-08, jcode session), after the AI assistant
(ADR 0020) was implemented. Before it, the agent had asked whether ADR 0016 should be
amended now that the variable chips are hidden
([tasks/task2/ai/14-feedback-focus-chip.md](/tasks/task2/ai/14-feedback-focus-chip.md)),
and had listed a missing guard against a double-click on Save.

## 🧑 Human (author), 23:50 UTC

> let's amend 0016, let's also debounce the commodity "Save"

The amendment is drafted as ADR 0021. The commodity Save in the Prices tab ignores
clicks while its request is running: saving fetches prices with pricehist, which
takes seconds, and a second click started a second save and fetch.

The agent drafted ADR 0021 as proposed and asked the author to accept it.

## 🧑 Human (author), 23:57 UTC

> accept 0021

ADR 0021 is accepted, and ADR 0016 is now `accepted, amended by 0021`.
