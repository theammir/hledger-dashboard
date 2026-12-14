> 🤖 Drafted by AI from [tasks/task3/ai/02-scope-answers.md](/tasks/task3/ai/02-scope-answers.md); reviewed by the author.

# 0030. Integration and E2E tests run against the Docker image

- Status: accepted, amended by [adr/0032-ci-on-github-actions-and-merge-policy.md](/adr/0032-ci-on-github-actions-and-merge-policy.md)
- Date: 2026-12-11
- Assignment: task3

## Context

Task 3 asks for integration tests that start the real dependencies (database, HTTP
server), E2E tests, and one command that brings everything up and runs all tests.
Today every server test calls `app.request()` in the same process, mostly over
in-memory adapters. Nothing tests the started server: its wiring in `main.ts`, the
DuckDB migrations on files, a real git remote, the `hledger` and `pricehist`
binaries, the port, or the web app against it. The author wants the project bundled
as a Dockerfile, even though they do not deploy it themselves.

The server's own dependencies are embedded or local: DuckDB is a library, the journal
remote is any git URL (a bare repository works), and hledger, pricehist and git are
binaries. Two of them reach the network: pricehist fetches prices from public
sources, and the assistant calls a model provider. Tests must not depend on either.

## Decision Drivers

- The assignment: one command starts the database, migrations and service, then runs
  every test.
- Test what would run in production, not a test-only wiring.
- Deterministic: no network, no real prices, no model calls, no personal data.
- Velocity: a fast loop while writing tests; the full run may take minutes.
- A Dockerfile that is not run by anything goes stale unnoticed.

## Considered Options

### Option A: more in-process tests over `app.request()`

- Pro: fast; the harness already exists (`server/test/support/deps.ts`).
- Con: never starts `main.ts`, the port or the binaries as deployed; the in-memory
  adapters stand in for the ones that break in practice (migrations, git, files).
- Con: no place for E2E, which needs a running server and the built web app.

### Option B: the built server as a host process

The test runner builds the server, starts `node server/dist/main.js` on a temporary
`DATA_DIR` with a local bare repository as `JOURNAL_REMOTE`, and waits for
`/api/health`.

- Pro: real wiring, migrations on files, real git and hledger, over HTTP.
- Pro: starts in a second; uses the binaries the Nix dev shell pins.
- Con: depends on the host's tools; the Dockerfile stays untested.

### Option C: the Docker image, started by the one command

`pnpm test:all` builds the image from the Dockerfile, starts a container with a
temporary volume for `DATA_DIR`, a bare repository mounted as the remote, and a
fake `pricehist`, and runs the integration and E2E suites against its mapped port.
The suites take only a base URL, so the same tests also run against a host process
(Option B) while they are being written.

- Pro: tests the artifact a deployment would run, including the Dockerfile itself.
- Pro: the image pins its own binaries; the host needs Docker and Node only.
- Pro: one switch keeps Option B's fast loop for development.
- Con: an image build takes minutes the first time; Docker must be running.
- Con: the container cannot see host paths by default, so the remote and the fake
  binary are mounted as volumes.

### Option D: Testcontainers or Docker Compose to orchestrate C

- Pro: lifecycle helpers (wait strategies, cleanup) out of the box.
- Con: a new dependency (Testcontainers) or a second config format (Compose) for one
  container; `docker run` with a health wait is a few lines.

## Decision

Chosen: **Option C**, with Option B as the development mode of the same suites,
because it is the only option that runs the image a deployment would run (the
production driver), it keeps the Dockerfile from going stale, and the base-URL
switch keeps the fast loop that velocity asks for.

**What is real and what is faked.** Real: the server process, DuckDB files and their
migrations, git with a bare remote, hledger, the HTTP port, the built web app in
Chromium. Faked at the process boundary only: `pricehist`, by a script set through
`PRICEHIST_BIN` that prints fixed prices for any pair, since real sources are on the
network. The model provider is not called (`AI_API_KEY` unset), and the assistant is
left out of E2E: a scripted fake model would test only the fake, not whether a
model's widgets work (the author's call, in
[tasks/task3/ai/03-mutation-scope-and-assistant-answers.md](/tasks/task3/ai/03-mutation-scope-and-assistant-answers.md)).
The assistant against a real model is what `pnpm eval` measures (ADR 0027).

**The image.** hledger ships no official Linux arm64 binary, and distribution
packages lag behind the version the dev shell pins (1.52.4), so the image
takes hledger, pricehist and git from the project's own Nix flake in a build stage,
copies their closure into a slim Node 24 stage, and serves the built web app from
the API's port so a container is a complete app.

**Layers of tests and where they run.**

| Layer                                                 | Runs on                     | Command                             |
| ----------------------------------------------------- | --------------------------- | ----------------------------------- |
| Unit and in-process (existing, plus `view/format.ts`) | Node, in-process            | `pnpm test` (part of `pnpm verify`) |
| Integration: HTTP against the server                  | container (or host process) | `pnpm test:integration`             |
| E2E: Playwright on the web app                        | container (or host process) | `pnpm test:e2e`                     |
| All of the above, image built and started             | Docker                      | `pnpm test:all`                     |

## Consequences

- Positive: the Dockerfile, `main.ts` wiring, migrations on files and the web build
  are all tested; a broken image fails `pnpm test:all`.
- Positive: integration and E2E share one start-up helper and one fixture journal.
- Negative / trade-off: `pnpm test:all` needs Docker and takes minutes, so it stays
  out of `pnpm verify` and the hooks, like the evals (ADR 0027).
- Negative / trade-off: the fake `pricehist` means price fetching against real
  sources is still checked only by hand.
- Follow-up: the server serves `web/dist` when it is present; the Nix flake exposes
  the runtime tools as a package for the image to build; Playwright's Chromium is
  downloaded by `playwright install` on the first run, since Nix does not package it
  for macOS.
