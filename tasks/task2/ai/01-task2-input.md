# Task 2 · 01 · Assignment input

The author's message that opened task 2, verbatim (2026-12-07 01:54 UTC,
jcode session). Saved before any spec work, as required by
[AGENTS.md](/AGENTS.md). The agent's replies are exported separately.

## 🧑 Human (author)

For the task 2, we need to implement the prototype of the app on static data: all basic use cases in the API and the webapp, define architectural decomposition layers. The task also requires to spec and implement logging (business processes traceable by business process id (traces)), and dependency management (DI, async local storage, contextvars, effect, something else), a proper global error handler, no big try/catches - i don't want to overengineer for our own usecase, so let's choose something that would help maintainability thiout being a burden. Then we spec the domain logic more carefully before the actual implementation.
