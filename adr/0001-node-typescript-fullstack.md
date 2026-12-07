> 🤖 Drafted by AI from [tasks/task1/ai/02-task1-input.md](/tasks/task1/ai/02-task1-input.md) and [tasks/task1/ai/03-stack-answers.md](/tasks/task1/ai/03-stack-answers.md); reviewed by the author.

# 0001. Node.js and TypeScript for both backend and frontend

- Status: accepted
- Date: 2026-12-06
- Assignment: task1

## Context

The app has a browser dashboard with a journal editor, and a backend that owns a git
working copy of the user's hledger journals. The backend's work is mostly I/O: it
runs `hledger`, `pricehist` and `git` as subprocesses, serves an HTTP API, pushes
updates to the browser, and relays a language server. The course does not prescribe
a language. The author considered a Go backend to keep server memory low.

## Decision Drivers

- One person maintains the whole project.
- Request and response types should be shared between server and client, so API
  changes break the build instead of the page.
- The hledger language server the author already uses (`hledger-lsp` by ptimoney)
  is an npm package.
- Single user, so throughput and memory matter less than development speed.

## Considered Options

### Option A: Node.js + TypeScript everywhere

- Pro: one language and toolchain; types shared across the API boundary.
- Pro: `hledger-lsp` runs in the same runtime; no extra install.
- Pro: Node handles subprocess- and stream-heavy work well.
- Con: higher resident memory than a Go binary (tens of MB more).

### Option B: Go backend, TypeScript frontend

- Pro: one static binary, low memory, simple deployment.
- Con: two languages, two toolchains, two sets of standards and hooks.
- Con: API types must be duplicated or generated.
- Con: `hledger-lsp` still needs Node at runtime, so Node is installed anyway.

### Option C: Haskell backend using hledger-lib directly

- Pro: exact hledger semantics without parsing CLI output.
- Con: heavy toolchain and slow builds; the frontend still needs TypeScript.
- Con: ties the backend to hledger-lib's internal API, which changes between releases.

## Decision

Chosen: **Option A**. Because `hledger-lsp` already needs Node, a Go backend would not
remove Node from the server. It would only add a second language and lose the shared
types.

## Consequences

- Positive: a single pnpm workspace (`server/`, `web/`) with one set of checks.
- Positive: the web client imports the server's route types (see ADR 0002).
- Negative: higher memory use than Go. Acceptable for one user; revisit only if
  the server ends up on a very small host.
- Follow-up: CPU-heavy work stays in `hledger` and DuckDB, not in JavaScript.
