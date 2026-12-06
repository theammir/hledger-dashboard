# Checks

Every automated check, what it catches, and where it runs. Hooks are defined in
[lefthook.yml](/lefthook.yml) and installed by `pnpm install`.

| Check              | Command                                                   | Catches                                                                        | pre-commit                               | pre-push     |
| ------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------- | ------------ |
| Format             | `biome format` (part of `biome check`)                    | Inconsistent formatting in TS, JS, JSON, CSS, Svelte, Markdown                 | ✓ staged files, auto-fixed and re-staged | ✓ whole repo |
| Lint               | `biome lint` (part of `biome check`)                      | Likely bugs, unused code, unsafe patterns; import order                        | ✓ staged files                           | ✓ whole repo |
| Typecheck (server) | `tsc --noEmit` in `server/`                               | Type errors, including strict null and index checks                            |                                          | ✓            |
| Typecheck (web)    | `svelte-check` in `web/`                                  | Type errors in `.svelte` and `.ts`, including API types shared with the server |                                          | ✓            |
| Smoke test         | `node --test` in `server/`                                | API fails to boot, or the `hledger` binary is missing or unusable              |                                          | ✓            |
| Build              | `tsc -p tsconfig.build.json` (server), `vite build` (web) | Code that typechecks but does not bundle or emit                               |                                          | ✓            |

`pnpm verify` runs all of them in order. Run it before asking for review.

## Why the split

Commit hooks must be fast enough to never be skipped, so they only touch staged
files. Everything that needs the whole project (types across packages, the build,
anything that spawns `hledger`) runs before push.

## Not checked automatically (yet)

- Bundle size budget for `web/`.
- That `tasks/taskN/spec.md` fits one page. Checked by hand against
  [spec-format.md](/standards/spec-format.md).
