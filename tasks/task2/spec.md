> 🤖 Drafted by AI from [tasks/task2/ai/01-task2-input.md](/tasks/task2/ai/01-task2-input.md), [tasks/task2/ai/02-scope-answers.md](/tasks/task2/ai/02-scope-answers.md), [tasks/task2/ai/03-sync-and-architecture-answers.md](/tasks/task2/ai/03-sync-and-architecture-answers.md) and [tasks/task2/ai/04-feedback-uuidv7-and-widgets.md](/tasks/task2/ai/04-feedback-uuidv7-and-widgets.md); the AI assistant from [tasks/task2/ai/16-ai-assistant-input.md](/tasks/task2/ai/16-ai-assistant-input.md) and [tasks/task2/ai/17-ai-assistant-preview-answers.md](/tasks/task2/ai/17-ai-assistant-preview-answers.md); reviewed by the author.

# Task 2: Specification

## Intent

Turn the task 1 architecture into a working prototype of every basic use case, in the
API and in the web app. It is built first on a fixed test journal, then on the real
persistent stores. Every business process must be traceable in the logs by one id. The
layers must let the second stage replace storage and subprocess code without touching
routes or business rules.

## Scope

**Stage A (static data).** A test journal in `server/fixtures/journal/`, split into
several files with `include`. At startup, hledger output for it is loaded into an
in-memory DuckDB. Every use case below works end to end. Widget and settings state is
kept in memory. Journal saves go to a temporary copy of the fixtures, and a revision
is a hash of its contents until git arrives in stage B. Only the files that
`hledger files` lists can be read or saved. Sync and price fetching are stubs that
return fixed results.

**Stage B (real DB).** A persistent `cache.duckdb` and `state.duckdb` with schema
migrations. Ingest is keyed by revision, and the new cache is switched in with one
transaction. Widget and settings writes are validated and carry row versions. A web
save sends `If-Match`. The sync job uses the git and pricehist adapters
([ADR 0014](/adr/0014-single-flight-sync-job.md)).

**Cross-cutting decisions:**

- layers and DI: [ADR 0010](/adr/0010-layers-and-dependency-injection.md);
- logging by business process id: [ADR 0011](/adr/0011-logging-and-process-tracing.md),
  with logs also kept in a file per day: [ADR 0022](/adr/0022-assistant-traces-usage-and-result-feedback.md);
- the global error handler: [ADR 0012](/adr/0012-error-handling.md);
- the widget format: [ADR 0013](/adr/0013-widget-definition-sql-echarts.md);
- data access without an ORM or query builder: [ADR 0015](/adr/0015-no-orm-sql-in-adapters.md);
- widget-owned bucket sizes and dashboard variables: [ADR 0016](/adr/0016-widget-buckets-and-dashboard-variables.md),
  with the variables not shown as chips: [ADR 0021](/adr/0021-dashboard-variables-not-shown-as-chips.md);
- price sources set in the dashboard: [ADR 0017](/adr/0017-price-sources-in-the-dashboard.md);
- a widget repeated per value, each copy hidden on its own: [ADR 0018](/adr/0018-repeated-widgets.md);
- dashboard sections, each with its own grid: [ADR 0019](/adr/0019-dashboard-sections.md);
- an AI assistant that drafts widget changes with the user's own key:
  [ADR 0020](/adr/0020-ai-widget-assistant.md), with its turns logged, its usage
  counted, and a sample of each proposed widget's rows shown to the model:
  [ADR 0022](/adr/0022-assistant-traces-usage-and-result-feedback.md).

**Domain rules** are in [tasks/task2/domain.md](/tasks/task2/domain.md):
account roles from an editable config, formulas, signs, time windows, and the
column-level schema.

**Later:** the LSP relay and editor completion, custom code widgets.

## Components / modules

![Components](/tasks/task2/diagrams/components.svg)

- **`server/src/` layers:**
  - `http/`: routes, validation, process context, `onError`.
  - `app/`: one factory per module, built once over its ports, returning its use
    cases ([ADR 0028](/adr/0028-use-cases-built-once-over-their-dependencies.md)).
  - `domain/`: pure types, rules and errors.
  - `ports/`: interfaces.
  - `adapters/`: hledger, DuckDB, git, pricehist, plus in-memory versions.
  - `jobs/`: the sync runner and the price timer.
  - `platform/`: the process context and the logger, importable from every layer.
  - `presets/`: the preset widget definitions seeded into a new dashboard.
  - `view/`: builds a widget's ECharts option; the browser imports it, and the server
    draws with it to check a widget ([ADR 0027](/adr/0027-one-check-pipeline-for-widgets-and-drafts.md)).
  - `main.ts`: the only place that wires the adapters and builds the `app/` modules,
    once, with `createUseCases`. Its startup ingest runs as its own process
    (`kind: startup`), next to the three entry points of
    [ADR 0011](/adr/0011-logging-and-process-tracing.md).
  - Each layer imports only these: `http/` → `app/`; `app/` → `ports/`, `presets/`,
    `view/`; `adapters/` and `jobs/` → `ports/`; all of these, `presets/` and `view/`
    → `domain/`; every layer → `platform/`, which imports none.
- **The Repo adapter** runs all git operations one at a time
  ([ADR 0007](/adr/0007-git-sync-single-writer.md)).
- **`web/`:**
  - a dashboard of preset widget definitions;
  - a generic widget runtime: SQL rows fill an ECharts `dataset`;
  - a journal editor;
  - an `api` wrapper that sends `X-Process-Id` and turns errors into `ApiError`.

**Preset widgets:**

- journal stats: transaction count, `!` count, first and last date;
- net-worth timeline: net worth, invested, and liabilities in red;
- big numbers with a sparkline: net worth, invested, savings rate;
- a cash-flow histogram: spending, investments and unspent per period, plus an
  expense-rate line;
- a spending pie with drill-down and back, with the same accounts as bars beside it,
  largest first;
- an exchange-rate explorer with its own zoom.

## Data

![Data model](/tasks/task2/diagrams/data.svg)

The journals are the source of truth. The cache (`REVISION`…`RATE`) is derived and
rebuilt per revision; widgets query only its read-only views. State (`SETTING`,
`WIDGET`, `PENDING_PRICE`, `SYNC_RUN`) is the app's own data. It lives in memory in
stage A and persists in stage B, where writes carry a `version` for optimistic locking.

## Key scenarios

![Scenarios](/tasks/task2/diagrams/scenarios.svg)

Each row runs as one business process with its own `processId`, a UUIDv7
([ADR 0011](/adr/0011-logging-and-process-tracing.md)).

| #   | Trigger                               | Data flow                                                                                                                                                                                                                     | Result                                                 |
| --- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| UC1 | Open dashboard, change range          | Widgets listed. Each widget's SQL runs with `$from $to $currency`, its own `window` and `$bucket`.                                                                                                                            | Tiles render; a failing query breaks only its own tile |
| UC2 | Click a pie slice or a cash-flow bar  | A slice pushes the widget's `$prefix`; a bar sets the dashboard variable `focus` (ADR 0016)                                                                                                                                   | Deeper breakdown; followers re-query for that bucket   |
| UC3 | Switch main currency                  | Rejected unless `kind = currency`. Stage B builds missing rates.                                                                                                                                                              | Widgets re-query in the new currency                   |
| UC4 | Create, edit, move or delete a widget | zod schema, then a dry run of the SQL over the journal's last year (ADR 0022), then stored with a version check                                                                                                               | Saved, or 422 for bad SQL / 409 for a stale version    |
| UC5 | Save a journal file                   | `If-Match` checked, then `hledger check`, commit (stage B: push), ingest, SSE                                                                                                                                                 | 200 and new revision, 422 with the line, or 409        |
| UC6 | Webhook, poll, Sync now               | Single-flight run: fetch; if it brought a push, commit pending prices and push; ingest the HEAD unless `REVISION` already has it                                                                                              | SSE `revision`; `SYNC_RUN` recorded                    |
| UC7 | Timer, Refresh prices, save a source  | Each `PRICE_SOURCE` fetched with pricehist from the day after its latest price into `PENDING_PRICE`, then the rates rebuilt (ADR 0017)                                                                                        | SSE `rates`; failed sources listed                     |
| UC8 | Prompt on a section or a widget       | The model gets the draft's earlier turns, reads the section with the draft over it, proposes changes checked like UC4 and for overlap, drawn on the server, sees their rows and fixes or finishes (ADR 0020, 0022–0024, 0027) | A live preview to refine, save (409 if stale) or drop  |

## Acceptance criteria

- [ ] AC1: Stage A: the server starts on the fixture journal, and every preset widget's
      SQL returns rows (`server/test/widgets.test.ts`).
- [ ] AC2: UC1–UC8 have routes in the typed client, each covered by an `app.request()`
      test, and are reachable in the web app.
- [ ] AC3: The layer rule is checked automatically. A forbidden import fails `pnpm verify`.
- [ ] AC4: For one UC5 request with `X-Process-Id`, the test captures the logs. Every
      line, including those from ingest, carries that id. The response echoes it.
- [ ] AC5: Each `AppError` maps to its status and a `problem+json` body with `code` and
      `processId`. An unknown error gives a 500 without a stack in the body (test).
      Every `try {`, `.catch(` and two-callback `.then(` in `server/src` and `web/src`
      has a `// Caught:` comment (architecture test, ADR 0026).
- [ ] AC6: Stage B: widgets and settings survive a restart. A repeated sync for an
      ingested HEAD is a no-op. Three triggers during a run cause exactly one more run.
      A stale version or a stale `If-Match` returns 409 (tests).
- [ ] AC7: Stage B: on the fixture journal, the net-worth preset's SQL matches
      `hledger bal --value=end,<CUR>` (parity test).
- [ ] AC8: ADRs [0010](/adr/0010-layers-and-dependency-injection.md)–[0028](/adr/0028-use-cases-built-once-over-their-dependencies.md)
      exist; the diagrams exist as `.mmd` and `.svg` in [tasks/task2/diagrams/](/tasks/task2/diagrams/).
- [ ] AC9: `pnpm verify` passes.
