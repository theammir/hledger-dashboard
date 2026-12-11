# Task 3 · 03 · Author's answers on mutation scope and the assistant in E2E

The agent asked whether ADRs 0030 and 0031 and the spec are accepted, whether
mutation testing covers `format.ts` alone or a critical module too, and whether E2E
covers the assistant through a scripted fake OpenAI-compatible server. It also
pointed out that `task2-submitted` was not tagged yet.

## 🧑 Human (author), 2026-12-11 01:16 UTC

> Tag task2-submitted. Mutation testing could cover a critical module as well. And for e2e don't do a fake server, it doesn't really test anything.

The agent tagged the merge of PR 2 (`8f8ea13`) as `task2-submitted`. It picked
`server/src/domain/prices-journal.ts` as the critical module for mutation testing:
it decides what the server writes into the prices file of the journal, which is the
source of truth. The spec and ADR 0030 now leave the assistant out of E2E.
