> 🤖 Drafted by AI from [tasks/task1/ai/02-task1-input.md](/tasks/task1/ai/02-task1-input.md), [tasks/task1/ai/03-stack-answers.md](/tasks/task1/ai/03-stack-answers.md) and [tasks/task1/ai/04-sync-and-prices-answers.md](/tasks/task1/ai/04-sync-and-prices-answers.md); reviewed by the author.
> Brought up to date with the code during task 2, from [tasks/task2/ai/19-task1-diagrams-input.md](/tasks/task2/ai/19-task1-diagrams-input.md); the submitted version is under the tag `task1-submitted`.

# Task 1: Specification

## Intent

A self-hosted, single-user finance dashboard built entirely on the author's own hledger
journals in a git repository. hledger stays the accounting engine and the journals stay
the only source of truth. The service adds widgets with live updates, a web journal editor
with LSP support, daily exchange rates shown in a switchable main currency, and an
optional AI assistant that drafts widgets with the author's own model key.

## Scope

**Task 1 delivers:** the idea and repository ([README.md](/README.md)); tooling and git
hooks ([ADR 0009](/adr/0009-tooling.md)); [standards/](/standards/README.md); this
architecture; ADRs [0001](/adr/0001-node-typescript-fullstack.md)–[0009](/adr/0009-tooling.md);
a skeleton (`server/` health endpoint, `web/` page).

**Later:** ingest, widgets, editor, sync, price fetching, natural-language widgets.
All of these were built in [task 2](/tasks/task2/spec.md), except the editor's LSP
relay, which is still planned (dashed in the diagram).

## Components / modules

![Components](/tasks/task1/diagrams/components.svg)

- `web/` is a Svelte SPA:
  - the dashboard: sections, each a tile grid of ECharts widgets, with a date range
    and the main currency; the assistant's draft is previewed in place;
  - the journal editor: CodeMirror with vim mode; `hledger-lsp` through a WebSocket
    relay is planned;
  - the Prices tab (a price source per commodity) and the Sync tab (runs, Sync now);
  - a typed Hono client.
- `server/` is a Node + Hono process; its modules are in the diagram.
  - The Repo service is the only writer of the git working copy. Webhook, poll and
    Sync now go through one sync runner, so runs never overlap.
  - `hledger`, `pricehist` and `git` run as subprocesses.
  - The assistant calls a model provider (OpenRouter or any OpenAI-compatible API)
    over HTTPS when `AI_API_KEY` and `AI_MODEL` are set; it is off otherwise.

## Data

![Data model](/tasks/task1/diagrams/data.svg)

| Store          | Contents                                                                                                                                  | Lifetime                                              |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Git repository | Journals, prices journal, `commodity` directives tagged `kind: currency` or `kind: asset`                                                 | Source of truth                                       |
| `cache.duckdb` | Revisions, transactions, postings (in their own commodity), accounts, commodities, prices, daily `rate` per (commodity, display currency) | Rebuilt on every revision; can be deleted at any time |
| `state.duckdb` | Settings (main currency), sections, widgets (definition, grid in the section, origin), price sources, pending prices, sync runs           | Persistent; numbered migrations                       |

Rates are computed by hledger, not by our code ([ADR 0006](/adr/0006-duckdb-derived-cache.md)).
Only `kind = currency` commodities can be the main currency. Column-level schema:
[tasks/task2/domain.md](/tasks/task2/domain.md).

## Key scenarios

![Scenarios](/tasks/task1/diagrams/scenarios.svg)

| #   | Trigger                           | Data flow                                                                                                                        | Result                                             |
| --- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| S1  | Author pushes from a local editor | Webhook, poll or Sync now → one sync run → fetch, fast-forward → pending prices committed on top and pushed → re-ingest → rates  | Dashboard refreshes via SSE                        |
| S2  | Save in the web editor            | `hledger check` → one commit with the edit and pending prices → push; if the remote moved, rebase; on conflict, return 409       | Same as S1, or the conflict is shown in the editor |
| S3  | Daily timer, or Refresh in Prices | `pricehist` per configured source, from the day after the latest known price → new rows into pending prices → rebuild rates only | Values use fresh rates; nothing is committed yet   |
| S4  | Main currency switched            | Setting saved; rates for every currency are built at ingest                                                                      | Widgets re-query in the new currency               |
| S5  | Date range changed, or a click    | Widget SQL re-runs with new bounds, a deeper account prefix, or a variable another widget set                                    | No writes                                          |
| S6  | Prompt to the assistant           | Section and draft → model → proposed changes checked like the widget editor → draft; Save writes it if no widget changed since   | Live preview to refine; nothing saved until Save   |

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
