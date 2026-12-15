# Checks

Every automated check, what it catches, and where it runs. Hooks are defined in
[lefthook.yml](/lefthook.yml) and installed by `pnpm install`.

| Check              | Command                                                                                | Catches                                                                                                                                                                                                                                                                                                                | pre-commit                               | pre-push     | CI job                       |
| ------------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------ | ---------------------------- |
| Format             | `biome format` (part of `biome check`)                                                 | Inconsistent formatting in TS, JS, JSON, CSS, Svelte, Markdown                                                                                                                                                                                                                                                         | ✓ staged files, auto-fixed and re-staged | ✓ whole repo | check                        |
| Lint               | `biome lint` (part of `biome check`)                                                   | Likely bugs, unused code, unsafe patterns; import order                                                                                                                                                                                                                                                                | ✓ staged files                           | ✓ whole repo | check                        |
| Typecheck (server) | `tsc --noEmit` in `server/`                                                            | Type errors, including strict null and index checks                                                                                                                                                                                                                                                                    |                                          | ✓            | check                        |
| Typecheck (web)    | `svelte-check` in `web/`                                                               | Type errors in `.svelte` and `.ts`, including API types shared with the server                                                                                                                                                                                                                                         |                                          | ✓            | check                        |
| Tests (server)     | `node --test` in `server/`                                                             | API fails to boot, `hledger` missing; regressions in use cases and adapters                                                                                                                                                                                                                                            |                                          |              | test                         |
| Architecture       | `server/test/architecture.test.ts` (part of server tests)                              | an import a layer's rule does not allow, or a folder with no rule (ADR 0010); SQL outside `adapters/` (ADR 0015); a function in `server/src/app` other than an exported `create*` factory that takes `deps` or a `Deps` type (ADR 0028); a catch in `server/src` or `web/src` without a `// Caught:` reason (ADR 0026) |                                          |              | test                         |
| Widget checks      | `server/test/checks.test.ts` (part of server tests)                                    | A named check (ADR 0027) without a case that trips it; a preset or an example of `server/src/presets/examples.ts` (ADR 0029) that stops passing the checks; a snapshot of ECharts' reference made for another ECharts version                                                                                          |                                          |              | test                         |
| Tests (web)        | `node --test` in `web/`                                                                | Regressions in the widget runtime (formatters, templates, data shapes) and process ids                                                                                                                                                                                                                                 |                                          |              | test                         |
| Tests (rates)      | `node --test` in `packages/rates/`                                                     | Daily-rate planning that keeps a wrong day or pair (ADR 0036), CSV reading, the run limit; against hledger, an update from a previous basis that differs from computing every day                                                                                                                                      |                                          |              | test                         |
| Build              | `tsc -p tsconfig.build.json` (server, rates), `vite build` (web)                       | Code that typechecks but does not bundle or emit                                                                                                                                                                                                                                                                       |                                          | ✓            | check                        |
| Commit messages    | `commitlint --from <base> --to <head>` ([commitlint.config.js](/commitlint.config.js)) | A commit in a pull request whose message is not a [Conventional Commit](https://www.conventionalcommits.org/); merge commits are skipped                                                                                                                                                                               |                                          |              | commits (pull requests only) |

`pnpm verify` runs all of them but the commit messages, in order. Run it before
asking for review.

The CI column names the job in [.github/workflows/ci.yml](/.github/workflows/ci.yml)
(ADR 0032). On a pull request, branch protection requires `check`, `test`, `test-all`
and `commits` to pass before the merge, for the author too. On `master`, `publish`
takes the place of `test-all`: it runs the same tests and pushes the image, and
`deploy` sends it to staging (ADR 0033).

## Assistant evals (by hand only)

`pnpm eval` runs the request set in `server/evals/requests.json` through the
assistant against the test journal (ADR 0027): `--via seat` (default) uses Claude
Haiku through `jcode run`, `--via assistant` the model in `AI_MODEL`. It writes one
JSON line per request to `DATA_DIR/evals/`: the outcome, the check ids that rejected
proposals, the rounds and the cost. It calls a model and takes minutes, so it is
never part of `pnpm verify`, the hooks or CI.

## Tests by layer

Task 3 ([tasks/task3/spec.md](/tasks/task3/spec.md)) adds the layers above the
in-process tests. None of them is in the hooks or `pnpm verify`: they start servers
and a browser and take minutes. CI runs all but mutation testing.

| Layer       | Command                 | CI job                                                        | Catches                                                                                                                                                                       |
| ----------- | ----------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coverage    | part of `pnpm test`     | test                                                          | Branches no test reaches: totals and the files below 80% of branches, lowest first; written to `server/coverage/lcov.info`. A report to fix from, never a gate (ADR 0031)     |
| Integration | `pnpm test:integration` | test-all, publish                                             | Wiring in `main.ts`, migrations on files, a restart losing data, a save not reaching the git remote, sync running more than once for triggers that came together (ADR 0030)   |
| E2E         | `pnpm test:e2e`         | test-all, publish                                             | The web app against the server: tiles that fail to draw, drill-down, the currency switch, editor saves, Sync now, a new currency's price source, the save conflict            |
| All         | `pnpm test:all`         | test-all, publish (without the unit tests, which `test` runs) | All of the above, with integration and E2E against the Docker image, so a broken Dockerfile fails too                                                                         |
| Mutation    | `pnpm test:mutation`    |                                                               | Code the unit tests run but do not check, in `view/format.ts` and `domain/prices-journal.ts`; survivors are classified in [tasks/task3/mutation.md](/tasks/task3/mutation.md) |

Only `pricehist` is faked in integration and E2E tests
([tests/support/fake-pricehist.mjs](/tests/support/fake-pricehist.mjs)); the
assistant is not called.

## Tests are not in the hooks

Tests spawn `hledger` and ingest the test journal, so they take seconds. CI runs
them on every pull request; run `pnpm test` (or `pnpm verify`) by hand before
pushing to find a failure sooner.

## Why the split

Commit hooks must be fast enough to never be skipped, so they only touch staged
files. Checks that need the whole project (types across packages, the build) run
before push.

## Not checked automatically (yet)

- Bundle size budget for `web/`.
- That `tasks/taskN/spec.md` fits one page. Checked by hand against
  [spec-format.md](/standards/spec-format.md).
