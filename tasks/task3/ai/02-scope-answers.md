# Task 3 · 02 · Author's scope answers

The agent read the test suite and measured coverage with Node's built-in coverage:
98.8% of lines and 88.7% of branches in `server/src`, lowest in
`adapters/openai/inference.ts` (47%), `domain/draft-schema.ts` (67%) and
`app/assist-ids.ts` (73%). It asked seven questions:

1. Branch: PR 2 was still open, so `task3` from `master` would lack task 2's code.
2. The unit module to cover in full: `view/format.ts` (its money formatter ignores
   `precision`, a known gap mutation testing should find), `domain/period.ts`, or
   `app/assist-ids.ts`.
3. Integration tests: the built server started as a real process on a temporary
   `DATA_DIR` (DuckDB on disk with its migrations, a git remote, hledger), driven
   over HTTP.
4. E2E: Playwright on the Svelte app against that server, with Chromium from Nix;
   flows: dashboard, drill-down, currency switch, a journal save and a 409. Whether
   the assistant is covered through a scripted fake OpenAI-compatible server.
5. One command: `pnpm test:all` or `make test`; no Docker is needed, since DuckDB is
   embedded and the git remote is local.
6. Mutation testing with Stryker through its command runner (it has no `node:test`
   runner); scope: the unit module alone or one critical module too.
7. A coverage gate in `pnpm verify`, or a report only.

## 🧑 Human (author), 2026-12-11 01:06 UTC

> Merged pull request 2. Make the task3 branch. I say we bundle the project as a dockerfile, even if we don't personally use it. No make is fine. Covering format.ts will do. Let's ADR integration tests. For e2e, I agree, I propose also testing making changes in the editor and syncing, adding currencies and selecting their price sources. Coverage gate: let's include this decision in an ADR, as my opinion is that hard-blocking on low coverage harms velocity, so it should be reported to be fixed.

The agent branched `task3` from `master` at the merge of PR 2 and drafted
[ADR 0030](/adr/0030-integration-and-e2e-tests-against-the-docker-image.md) (integration
and E2E tests, the Dockerfile, one command) and
[ADR 0031](/adr/0031-coverage-reported-not-gated.md) (coverage reported, not gated).
Questions 6 (mutation scope) and the assistant in E2E were left open.
