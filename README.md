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
- **Exchange rates fetched daily** with `pricehist`. They are committed to your
  repository together with your next edit, never on their own.
- **Dashboard of widgets** on a resizable tile grid: drill-down pie and sunburst
  charts by account hierarchy, histograms, multi-line time series. Every widget
  follows the selected date range.
- **Journal editor in the browser:** CodeMirror with vim mode, connected to
  `hledger-lsp` for completion, diagnostics and formatting.
- **Planned:** describe a widget in natural language and an LLM generates its
  definition (a query plus a chart spec). No backend change is needed.

Single user, single tenant. Architecture: [tasks/task1/spec.md](/tasks/task1/spec.md)
and the [ADRs](/adr/).

## Development

Requires Nix (or Node 24, pnpm, hledger, pricehist and lefthook installed by hand).

```sh
nix develop          # or: direnv allow
pnpm install         # also installs the git hooks
pnpm --filter @hledger-dashboard/server dev   # API on :8787
pnpm --filter @hledger-dashboard/web dev      # UI on :5173, proxies /api
pnpm verify          # everything the hooks check: format, lint, types, tests, build
```

Stage A (task 2) runs on the generated test journal in `server/fixtures/journal/`
(regenerate with `node server/fixtures/generate.ts`). It is copied to a temporary
directory at startup, so saves in the web editor never touch the committed files.
Account roles and the default currency are in `server/config/accounts.json`.

| Variable       | Default                   | Meaning                                 |
| -------------- | ------------------------- | --------------------------------------- |
| `JOURNAL_DIR`  | `server/fixtures/journal` | Directory copied as the working journal |
| `JOURNAL_MAIN` | `main.journal`            | Main file inside it                     |
| `HLEDGER_BIN`  | `hledger`                 | hledger binary                          |
| `LOG_LEVEL`    | `info`                    | pino log level                          |
| `PORT`         | `8787`                    | API port                                |

Every log line carries a `processId`. The web app sends one per user action and
shows it in error messages, so `grep <processId>` on the server output shows that
action from the request to the ingest it caused.

Repository layout and conventions: [AGENTS.md](/AGENTS.md). Project standards:
[standards/](/standards/README.md).

## Assignments: start review here

| Assignment | Defense (read first)                              | Spec                         | ADRs                                                                                                             | Submitted state       |
| ---------- | ------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------- |
| Task 1     | [tasks/task1/DEFENSE.md](/tasks/task1/DEFENSE.md) | [spec](/tasks/task1/spec.md) | [0001](/adr/0001-node-typescript-fullstack.md)–[0009](/adr/0009-tooling.md)                                      | tag `task1-submitted` |
| Task 2     | [tasks/task2/DEFENSE.md](/tasks/task2/DEFENSE.md) | [spec](/tasks/task2/spec.md) | [0010](/adr/0010-layers-and-dependency-injection.md)–[0016](/adr/0016-widget-buckets-and-dashboard-variables.md) | in progress           |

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
