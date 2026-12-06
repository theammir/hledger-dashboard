> 🤖 Drafted by AI from [tasks/task1/ai/02-task1-input.md](/tasks/task1/ai/02-task1-input.md), [tasks/task1/ai/03-stack-answers.md](/tasks/task1/ai/03-stack-answers.md) and [tasks/task1/ai/04-sync-and-prices-answers.md](/tasks/task1/ai/04-sync-and-prices-answers.md); reviewed by the author.

# Task 1: Specification

## Intent

A self-hosted, single-user finance dashboard built entirely on the author's own hledger
journals in a git repository. hledger stays the accounting engine and the journals stay
the only source of truth. The service adds widgets with live updates, a web journal editor
with LSP support, and daily exchange rates shown in a switchable main currency.

## Scope

**Task 1 delivers:** the idea and repository ([README.md](/README.md)); tooling and git
hooks ([ADR 0009](/adr/0009-tooling.md)); [standards/](/standards/README.md); this
architecture; ADRs [0001](/adr/0001-node-typescript-fullstack.md)–[0009](/adr/0009-tooling.md);
a skeleton (`server/` health endpoint, `web/` page).

**Later:** ingest, widgets, editor, sync, price fetching, natural-language widgets.

## Components / modules

![Components](/tasks/task1/diagrams/components.svg)

- `web/` is a Svelte SPA with three parts:
  - the dashboard: a tile grid of ECharts widgets, a date range and the main currency;
  - the journal editor: CodeMirror, connected to `hledger-lsp` through a WebSocket relay;
  - a typed Hono client.
- `server/` is a Node + Hono process; its modules are in the diagram.
  - The Repo service is the only writer of the git working copy.
  - `hledger`, `pricehist`, `git` and `hledger-lsp` run as subprocesses.

## Data

![Data model](/tasks/task1/diagrams/data.svg)

| Store          | Contents                                                                                                                                  | Lifetime                                              |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Git repository | Journals, prices journal, `commodity` directives tagged `type: currency` or `type: asset`                                                 | Source of truth                                       |
| `cache.duckdb` | Revisions, transactions, postings (in their own commodity), accounts, commodities, prices, daily `rate` per (commodity, display currency) | Rebuilt on every revision; can be deleted at any time |
| `state.duckdb` | Settings (main currency), widgets (query, ECharts option, grid position), pending prices                                                  | Persistent                                            |

Rates are computed by hledger, not by our code ([ADR 0006](/adr/0006-duckdb-derived-cache.md)).
Only `kind = currency` commodities can be the main currency.

## Key scenarios

![Scenarios](/tasks/task1/diagrams/scenarios.svg)

| #   | Trigger                                 | Data flow                                                                                                                  | Result                                             |
| --- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| S1  | Author pushes from a local editor       | Webhook or poll → fetch, fast-forward → pending prices committed on top and pushed → re-ingest → rebuild rates             | Dashboard refreshes via SSE                        |
| S2  | Save in the web editor                  | `hledger check` → one commit with the edit and pending prices → push; if the remote moved, rebase; on conflict, return 409 | Same as S1, or the conflict is shown in the editor |
| S3  | Daily timer                             | `pricehist` over a trailing window → new rows into pending prices → rebuild rates only                                     | Values use fresh rates; nothing is committed yet   |
| S4  | Main currency switched                  | Setting saved → rates for that currency built if missing                                                                   | Widgets re-query in the new currency               |
| S5  | Date range changed, or drill-down click | Widget SQL re-runs with new bounds or a deeper account prefix                                                              | No writes                                          |

## Acceptance criteria

- [ ] AC1: [README.md](/README.md) describes the idea and links every assignment.
- [ ] AC2: In `nix develop`, `pnpm install && pnpm verify` passes: format, lint,
      typecheck, smoke test, build.
- [ ] AC3: The pre-commit hook formats and lints staged files. The pre-push hook runs
      check, typecheck, smoke test and build ([lefthook.yml](/lefthook.yml)).
- [ ] AC4: [standards/](/standards/README.md) defines the spec format, ADRs (MADR), the
      Definition of Done and the list of checks.
- [ ] AC5: Every ADR in [adr/](/adr/) lists options with pros and cons, plus consequences.
- [ ] AC6: The three diagrams exist as `.mmd` source and rendered `.svg` in
      [tasks/task1/diagrams/](/tasks/task1/diagrams/).
- [ ] AC7: The smoke test checks that `GET /api/health` returns the hledger version
      ([server/test/smoke.test.ts](/server/test/smoke.test.ts)).
