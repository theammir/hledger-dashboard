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
- One definition of the environment: the dev shell, CI and the image that staging
  runs take every tool from `flake.lock`, so what is tested on the author's machine
  and in CI is what staging runs, short of the platform
  ([tasks/task4/ai/06-environment-parity.md](/tasks/task4/ai/06-environment-parity.md)).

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

| Job        | Runs                                                                           |
| ---------- | ------------------------------------------------------------------------------ |
| `check`    | `biome ci` (format and lint), typecheck, build                                 |
| `test`     | `pnpm test` (server, with the coverage report) and the web tests               |
| `test-all` | `pnpm test:all`: image build, integration, E2E; on `master`, pushes that image |
| `commits`  | commitlint over the PR's commits; merge commits are skipped (PRs only)         |
| `deploy`   | on `master` only, after the others: the deploy webhook (ADR 0033)              |

Each job enters the flake's dev shell, with the Nix store and the pnpm store cached.
Jobs run on GitHub's ARM Linux runner (`ubuntu-24.04-arm`), the platform staging runs
on (ADR 0033).

**One environment definition (amends [ADR 0030](/adr/0030-integration-and-e2e-tests-against-the-docker-image.md),
the image).** The image already takes hledger, pricehist and git from the flake. Two
parts of it still do not, and this ADR changes them:

- **Node at run time.** Today it comes from the `node:24-slim` base image, whose 24.x
  minor is whatever the tag points to on the day of the build (the dev shell has
  24.22.3). Instead, `nodejs_24` joins the flake's `runtime-tools`, and the last stage
  becomes a plain `debian:bookworm-slim` with that closure copied in, as the tools
  are now. Debian stays for a shell and `docker exec` when something goes wrong.
- **The build stage.** Today it installs pnpm with `npm install --global` on
  `node:24-slim`. Instead, it runs in the Nix stage with `nix develop --command`, the
  same dev shell as the author's machine and CI, so `pnpm install` and `pnpm build`
  use the flake's Node and pnpm.

What stays different is the platform: the author builds and tests on darwin-arm64,
CI and staging on linux-arm64. A development container on macOS would close that
gap too, but it runs in Docker Desktop's virtual machine: slow mounted files,
unreliable file watching for Vite, and a second Linux `node_modules` for DuckDB's
native module. CI on ARM Linux catches the Linux-only failures before the merge
instead.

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
- Negative / trade-off: DuckDB's Node module is a prebuilt binary for glibc Linux;
  under the flake's Node it loads against the flake's glibc and libstdc++ instead of
  Debian's. `pnpm test:all` shows whether it works before anything is deployed.
- Negative / trade-off: `test-all` builds the image and runs a browser; it is the
  slowest job (several minutes on a cold cache).
- Negative / trade-off: commitlint adds two dev dependencies, which must pass the
  author's minimum release age policy.
- Follow-up: when this ADR is accepted, ADR 0030's status becomes
  `accepted, amended by 0032`.
- Follow-up: [standards/checks.md](/standards/checks.md) gets a CI column; the hooks
  stay as the fast local loop.
