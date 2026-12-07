# Task 2 · 03 · Author's question on sync idempotency

The author's question about the stage B sync design, verbatim
(2026-12-07 02:35 UTC, jcode session).

## 🧑 Human (author)

In stage b, do we need idempotency per commit sha? is the plan to have a sync be an atomic job end-to-end per commit sha arrived via webhook?

## 🧑 Human (author), 2026-12-07 02:40 UTC

Reply to the agent's proposal (sync converges on the remote HEAD; idempotency keyed by the ingested revision):

Ok, it's fine.

## 🧑 Human (author), 2026-12-07 02:44 UTC

Reply to the agent's design of layers, DI, logging and errors:

Sounds about right.
