# hledger-dashboard

A self-hosted personal finance dashboard backed entirely by plain-text
[hledger](https://hledger.org) journals in your own git repository.

You keep writing journals the way you already do, in any editor, and push them.
The dashboard picks up every push, and also lets you edit the journals in the
browser, with the same language server you use locally. Both paths commit to the
same remote.

## What it does

- **Journals are the source of truth.** Everything shown is derived from the
  journals by the `hledger` binary. The app's database is a cache that can be
  deleted and rebuilt at any time.
- **Multiple currencies and assets.** Commodities are tagged in the journal as
  currencies (eligible as the display currency) or assets (stocks and other
  valuables). All amounts can be shown in one main currency, switchable at any
  time, using hledger's `-X` valuation, which also derives inverse and cross rates.
- **Exchange rates fetched daily** with `pricehist`, from sources set per
  commodity in the Prices tab. They are committed to your repository together
  with your next edit, or after a push of yours reaches the server.
- **Dashboard of widgets** on a resizable tile grid: drill-down pie and sunburst
  charts by account hierarchy, histograms, multi-line time series. Every widget
  follows the selected date range.
- **Journal editor in the browser:** CodeMirror with vim mode, connected to
  `hledger-lsp` for completion, diagnostics and formatting.
- **AI assistant (bring your own key):** ask for widgets to be added, changed or
  removed in a section, in plain words. The result is a live preview you can use
  and refine with more prompts before saving it. Any OpenAI-compatible API works;
  OpenRouter is the default.

Single user, single tenant. Architecture: [tasks/task1/spec.md](/tasks/task1/spec.md)
and the [ADRs](/adr/).

## Development

Requires Nix (or Node 24, pnpm, hledger, pricehist and lefthook installed by hand).

```sh
nix develop          # or: direnv allow
pnpm install         # also installs the git hooks
pnpm --filter @hledger-dashboard/server dev   # API on :8787
pnpm --filter @hledger-dashboard/web dev      # UI on :5173, proxies /api
                                              # (to another API: API_URL=http://localhost:8788)
pnpm verify          # everything the hooks check: format, lint, types, tests, build
pnpm test:all        # every test against the Docker image: unit, integration, E2E
```

Tests ([standards/checks.md](/standards/checks.md#tests-by-layer), ADR 0030):

| Command                 | Runs                                                                                  | Needs                     |
| ----------------------- | ------------------------------------------------------------------------------------- | ------------------------- |
| `pnpm test`             | unit and in-process tests, with the coverage report (ADR 0031)                        | the dev shell             |
| `pnpm test:integration` | `tests/integration/` over HTTP against a started server                               | the dev shell; `web/dist` |
| `pnpm test:e2e`         | `tests/e2e/`: Playwright in Chromium against a started server                         | as above, and Chromium    |
| `pnpm test:all`         | all of the above, with the integration and E2E tests against the Docker image         | Docker                    |
| `pnpm test:mutation`    | Stryker on two modules; report in [tasks/task3/mutation.md](/tasks/task3/mutation.md) | the dev shell             |

`test:integration` and `test:e2e` start the server from `server/src/main.ts`
(`TEST_TARGET=host`, the default), or a container from the image
(`TEST_TARGET=docker`, as `test:all` does). Each run gets its own data and journal
remote under `.test-run/`, where the server's logs and Playwright's report stay.

**Measurements.** `make` runs the load tests, profiles, query plans and Lighthouse
against the Docker image, on the test journal or a generated 10-year one; never in
CI. Targets and knobs: [Makefile](/Makefile) and [perf/README.md](/perf/README.md).
The latest numbers: [tasks/task5/bottlenecks.md](/tasks/task5/bottlenecks.md).

**Packages.** `server/` and `web/` are the app. `packages/rates/` computes the daily
exchange rates through hledger, with hledger passed in by the server (ADR 0035).
`tests/` holds the integration and E2E tests, `perf/` the measurement scripts.

**Docker.** The [Dockerfile](/Dockerfile) builds the whole app into one image: the
API and the web app on one port, and hledger, pricehist and git from the project's
Nix flake.

```sh
docker build -t hledger-dashboard .
docker run -p 8787:8787 -v dashboard-data:/data -e JOURNAL_REMOTE=… hledger-dashboard
```

The server keeps its data in `DATA_DIR`: `state.duckdb` (widgets, settings, pending
prices, sync runs), `cache.duckdb` (derived from the journal, safe to delete) and
`journal/`, its own git working copy of the journal repository. Without
`JOURNAL_REMOTE`, a local bare repository seeded from the generated test journal in
`server/fixtures/journal/` stands in for the remote (regenerate the fixtures with
`node server/fixtures/generate.ts`; delete `DATA_DIR` to start over). Account roles
and the default currency are in `server/config/accounts.json`.

| Variable               | Default               | Meaning                                                                      |
| ---------------------- | --------------------- | ---------------------------------------------------------------------------- |
| `DATA_DIR`             | `server/.data`        | Databases, the journal working copy, and `logs/` (one file per day, 30 days) |
| `JOURNAL_REMOTE`       | a seeded local repo   | Any URL git can clone and push to (ssh keys or a helper)                     |
| `JOURNAL_BRANCH`       | `main`                | Branch to follow and push to                                                 |
| `JOURNAL_MAIN`         | `main.journal`        | Main file, relative to the repository root                                   |
| `JOURNAL_AUTHOR_NAME`  | `hledger dashboard`   | Author of commits made by the server                                         |
| `JOURNAL_AUTHOR_EMAIL` | `dashboard@localhost` | Their email                                                                  |
| `SYNC_WEBHOOK_SECRET`  | none (webhook off)    | Secret of the push webhook at `POST /api/sync/webhook`                       |
| `SYNC_POLL_SECONDS`    | `300`                 | How often to fetch the remote; `0` turns polling off                         |
| `HLEDGER_BIN`          | `hledger`             | hledger binary                                                               |
| `PRICEHIST_BIN`        | `pricehist`           | pricehist binary                                                             |
| `AI_API_KEY`           | none (assistant off)  | Key for the model provider                                                   |
| `AI_MODEL`             | none (assistant off)  | Model id as the provider names it, e.g. `vendor/model` on OpenRouter         |
| `AI_BASE_URL`          | OpenRouter            | Any OpenAI-compatible API, e.g. `http://localhost:11434/v1` for Ollama       |
| `LOG_LEVEL`            | `info`                | pino log level                                                               |
| `PORT`                 | `8787`                | API port                                                                     |
| `WEB_DIR`              | none (API only)       | Built web app to serve next to the API (the Docker image sets it)            |

**Push webhook.** Point a webhook at `https://<host>/api/sync/webhook`, for push
events, with content type `application/json` and the same secret as
`SYNC_WEBHOOK_SECRET`. On Forgejo (or Gitea) pick the Forgejo type; on GitHub the
default type. Pushes to other branches are ignored. Without a webhook the server
still picks up pushes by polling.

Every log line carries a `processId`. The web app sends one per user action and
shows it in error messages, so `grep <processId>` on the server output shows that
action from the request to the ingest it caused.

Repository layout and conventions: [AGENTS.md](/AGENTS.md). Project standards:
[standards/](/standards/README.md).

## Assignments: start review here

| Assignment | Defense (read first)                              | Spec                         | ADRs                                                                                                                     | Submitted state       |
| ---------- | ------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------- |
| Task 1     | [tasks/task1/DEFENSE.md](/tasks/task1/DEFENSE.md) | [spec](/tasks/task1/spec.md) | [0001](/adr/0001-node-typescript-fullstack.md)–[0009](/adr/0009-tooling.md)                                              | tag `task1-submitted` |
| Task 2     | [tasks/task2/DEFENSE.md](/tasks/task2/DEFENSE.md) | [spec](/tasks/task2/spec.md) | [0010](/adr/0010-layers-and-dependency-injection.md)–[0029](/adr/0029-assistant-reads-examples-and-echarts-docs.md)      | tag `task2-submitted` |
| Task 3     | [tasks/task3/DEFENSE.md](/tasks/task3/DEFENSE.md) | [spec](/tasks/task3/spec.md) | [0030](/adr/0030-integration-and-e2e-tests-against-the-docker-image.md)–[0031](/adr/0031-coverage-reported-not-gated.md) | tag `task3-submitted` |
| Task 4     | [tasks/task4/DEFENSE.md](/tasks/task4/DEFENSE.md) | [spec](/tasks/task4/spec.md) | [0032](/adr/0032-ci-on-github-actions-and-merge-policy.md)–[0034](/adr/0034-state-migrations-in-steps-no-blue-green.md)  | tag `task4-submitted` |
| Task 5     | [tasks/task5/DEFENSE.md](/tasks/task5/DEFENSE.md) | [spec](/tasks/task5/spec.md) | [0035](/adr/0035-daily-rates-library-with-hledger-injected.md)–[0036](/adr/0036-rates-from-first-changed-price.md)       | in progress           |

Each assignment folder (`tasks/taskN/`) contains:

- `DEFENSE.md`: one-page defense, the entry point for review.
- `spec.md`: one-page specification, drafted by AI from the author's input in
  `tasks/taskN/ai/`. Format: [standards/spec-format.md](/standards/spec-format.md).
- `ai/`: verbatim prompt trace, feedback, and exported AI chats, indexed in
  `tasks/taskN/ai/README.md`.
- `diagrams/`: Mermaid sources together with their rendered SVGs.

Architecture decisions live in [adr/](/adr/) and are shared across assignments.

## AI-assisted work

Commits made with an AI assistant carry an `Agent:` trailer naming the tool and
model (`git log --grep '^Agent:'`). Author corrections to AI output are marked
in code with `FEEDBACK(taskN):` comments. See [AGENTS.md](/AGENTS.md) for the
full conventions.
