# Checks

Every automated check, what it catches, and where it runs. Hooks are defined in
[lefthook.yml](/lefthook.yml) and installed by `pnpm install`.

| Check              | Command                                                   | Catches                                                                                                                                                                                                                                                                                                                | pre-commit                               | pre-push     |
| ------------------ | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------ |
| Format             | `biome format` (part of `biome check`)                    | Inconsistent formatting in TS, JS, JSON, CSS, Svelte, Markdown                                                                                                                                                                                                                                                         | ✓ staged files, auto-fixed and re-staged | ✓ whole repo |
| Lint               | `biome lint` (part of `biome check`)                      | Likely bugs, unused code, unsafe patterns; import order                                                                                                                                                                                                                                                                | ✓ staged files                           | ✓ whole repo |
| Typecheck (server) | `tsc --noEmit` in `server/`                               | Type errors, including strict null and index checks                                                                                                                                                                                                                                                                    |                                          | ✓            |
| Typecheck (web)    | `svelte-check` in `web/`                                  | Type errors in `.svelte` and `.ts`, including API types shared with the server                                                                                                                                                                                                                                         |                                          | ✓            |
| Tests (server)     | `node --test` in `server/`                                | API fails to boot, `hledger` missing; regressions in use cases and adapters                                                                                                                                                                                                                                            |                                          | by hand      |
| Architecture       | `server/test/architecture.test.ts` (part of server tests) | an import a layer's rule does not allow, or a folder with no rule (ADR 0010); SQL outside `adapters/` (ADR 0015); a function in `server/src/app` other than an exported `create*` factory that takes `deps` or a `Deps` type (ADR 0028); a catch in `server/src` or `web/src` without a `// Caught:` reason (ADR 0026) |                                          | by hand      |
| Widget checks      | `server/test/checks.test.ts` (part of server tests)       | A named check (ADR 0027) without a case that trips it; a preset that stops passing its own checks                                                                                                                                                                                                                      |                                          | by hand      |
| Tests (web)        | `node --test` in `web/`                                   | Regressions in the widget runtime (formatters, templates, data shapes) and process ids                                                                                                                                                                                                                                 |                                          | by hand      |
| Build              | `tsc -p tsconfig.build.json` (server), `vite build` (web) | Code that typechecks but does not bundle or emit                                                                                                                                                                                                                                                                       |                                          | ✓            |

`pnpm verify` runs all of them in order. Run it before asking for review.

## Assistant evals (by hand only)

`pnpm eval` runs the request set in `server/evals/requests.json` through the
assistant against the test journal (ADR 0027): `--via seat` (default) uses Claude
Haiku through `jcode run`, `--via assistant` the model in `AI_MODEL`. It writes one
JSON line per request to `DATA_DIR/evals/`: the outcome, the check ids that rejected
proposals, the rounds and the cost. It calls a model and takes minutes, so it is
never part of `pnpm verify`, the hooks or CI.

## Tests are not in the hooks

Tests spawn `hledger` and ingest the test journal, so they take seconds. Until CI
runs them, run `pnpm test` (or `pnpm verify`) by hand before asking for review.

## Why the split

Commit hooks must be fast enough to never be skipped, so they only touch staged
files. Checks that need the whole project (types across packages, the build) run
before push.

## Not checked automatically (yet)

- Bundle size budget for `web/`.
- Tests, until CI exists (see above).
- That `tasks/taskN/spec.md` fits one page. Checked by hand against
  [spec-format.md](/standards/spec-format.md).
