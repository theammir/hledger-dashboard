> 🤖 Drafted by AI from [tasks/task4/ai/01-task4-input.md](/tasks/task4/ai/01-task4-input.md) and [tasks/task4/ai/03-scope-answers.md](/tasks/task4/ai/03-scope-answers.md); reviewed by the author.

# 0032. CI on GitHub Actions in the Nix dev shell; a merge needs every check green

- Status: proposed
- Date: 2026-12-14
- Assignment: task4

## Context

Until now every check ran on the author's machine: the git hooks run Biome, the
typecheck and the build ([lefthook.yml](/lefthook.yml)), and tests run by hand
(`pnpm verify`, `pnpm test:all`). Hooks can be skipped, and one was
(`f118f4d`, task 3). Task 4 asks for CI that checks style, lint, build, tests and
conventional commits, and blocks the merge into `master` until it is green. The
tests need hledger, pricehist and git at the versions the Nix flake pins
([ADR 0009](/adr/0009-tooling.md)), and `pnpm test:all` needs Docker.

## Decision Drivers

- A merge into `master` is impossible without green checks, for the author too.
- CI runs the same tools at the same versions as the dev shell, so a check never
  passes locally and fails in CI, or the other way round, because of a version.
- Conventional commits are enforced on every commit of a PR, since PRs are merged
  with merge commits and every commit lands on `master`; PR titles stay free
  ([tasks/task4/ai/03-scope-answers.md](/tasks/task4/ai/03-scope-answers.md)).
- Velocity: a PR gets its answer in minutes, and a failure names the check.

## Considered Options

### Option A: GitHub Actions, steps run inside `nix develop`

- Pro: the flake already pins Node, pnpm, hledger, pricehist and git; CI enters the
  same shell as the author, so versions cannot drift.
- Pro: Actions is where the repository and its pull requests are; required checks
  are a repository setting.
- Con: the first run downloads the Nix closure; a Nix store cache is needed to keep
  runs short.

### Option B: GitHub Actions with `setup-node` and tools installed one by one

- Pro: the usual setup, fast with the pnpm cache.
- Con: hledger has no official Linux arm64 build and distribution packages lag the
  pinned 1.52.4 (ADR 0030); pricehist comes from pip. Versions would differ from the
  dev shell.

### Option C: another CI service (GitLab CI, Woodpecker, a self-hosted runner)

- Pro: no vendor tie to GitHub.
- Con: the repository and its PRs are on GitHub; blocking a merge needs a status
  reported back and a second service to run. A self-hosted runner would sit on a
  machine of the author's, against the rule that CI does not reach staging.

### Option D: GitHub Actions, jobs run in a Docker container (`container:`)

- Pro: a familiar setup; with the image already cached on the runner, a job starts
  quickly.
- Con: the app image holds only the runtime (no pnpm, Biome, TypeScript or
  devDependencies), so CI would need a second image with the tools, built and
  published separately and rebuilt on every `flake.lock` change, or its versions
  drift from the dev shell. Public images instead (Node, hledger, pricehist) have the
  hledger problem of Option B.
- Con: `pnpm test:all` itself runs `docker build` and `docker run`; inside a container
  job that needs the host's Docker socket or Docker-in-Docker, and the test container's
  paths and network differ from the author's machine.
- Con: a cold pull of a tools image costs about as much as a cold Nix download.

For conventional commits:

- **commitlint** with `@commitlint/config-conventional`, over the PR's commits
  (`--from base --to head`): the common tool, one config file, clear messages. Con:
  two dev dependencies.
- A regular expression in a shell step: no dependency. Con: the rule (types, scopes,
  breaking changes, merge commits) is re-implemented and its messages are worse.

## Decision

Chosen: **Option A** with **commitlint**, because only the dev shell guarantees the
same tool versions, and commitlint is the standard check of the format.

**Workflow `.github/workflows/ci.yml`**, on every pull request into `master` and on
every push to `master`:

| Job        | Runs                                                                    |
| ---------- | ----------------------------------------------------------------------- |
| `check`    | `biome ci` (format and lint), typecheck, build                          |
| `test`     | `pnpm test` (server, with the coverage report) and the web tests        |
| `test-all` | `pnpm test:all`: image build, integration and E2E against the container |
| `commits`  | commitlint over the PR's commits; merge commits are skipped (PRs only)  |

Each job enters the flake's dev shell, with the Nix store and the pnpm store cached.
Jobs run on GitHub's ARM Linux runner (`ubuntu-24.04-arm`), the platform staging runs
on (ADR 0033).

**Merge policy for `master`**, set as a branch protection rule through the GitHub
API: a pull request is required; the four jobs are required status checks; the rule
applies to administrators too; force pushes and deletion are refused. No review is
required, since the author is the only developer and would have to approve their own
PR. PRs are merged with a merge commit, as [AGENTS.md](/AGENTS.md) requires.

## Consequences

- Positive: a PR that breaks formatting, types, the build, a test, the image or a
  commit message cannot be merged; the audit shows each one failing.
- Positive: skipping the hooks locally no longer reaches `master`.
- Negative / trade-off: the flake pins the same versions on every platform, but the
  author works on macOS (darwin-arm64) and CI and staging run Linux (linux-arm64).
  A bug in one platform's build of a tool, such as hledger, shows up only there;
  CI on Linux catches the ones staging would hit.
- Negative / trade-off: `test-all` builds the image and runs a browser; it is the
  slowest job (several minutes on a cold cache).
- Negative / trade-off: commitlint adds two dev dependencies, which must pass the
  author's minimum release age policy.
- Follow-up: [standards/checks.md](/standards/checks.md) gets a CI column; the hooks
  stay as the fast local loop.
