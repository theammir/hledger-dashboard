> 🤖 Drafted by AI from [tasks/task1/ai/02-task1-input.md](/tasks/task1/ai/02-task1-input.md), [tasks/task1/ai/03-stack-answers.md](/tasks/task1/ai/03-stack-answers.md) and [tasks/task1/ai/04-sync-and-prices-answers.md](/tasks/task1/ai/04-sync-and-prices-answers.md); reviewed by the author.

# 0009. Tooling: pnpm workspace, Biome, lefthook, Nix dev shell

- Status: accepted
- Date: 2026-12-06
- Assignment: task1

## Context

Task 1 requires package management, a code style with a formatter, a linter or
static analysis, and git hooks on commit and push that run formatting, linting, a
smoke test and the build. The backend also depends on non-JavaScript binaries:
`hledger`, `pricehist` and `git`.

## Decision Drivers

- One version of each tool, pinned in one place.
- Hooks fast enough on commit that nobody skips them.
- Reproducible setup for the non-JavaScript binaries.

## Considered Options

### Formatter and linter

- **Biome**. Pro: one fast binary does formatting, linting and import sorting for TS,
  JSON, CSS, Svelte and Markdown. Con: Svelte support covers the `<script>` block
  only, so unused-variable rules are off for `.svelte` files.
- **ESLint + Prettier** (+ Svelte plugins). Pro: complete Svelte template linting,
  biggest rule ecosystem. Con: two tools, several plugins and configs, much slower.

### Type checking

- **`tsc` (server) + `svelte-check` (web), TypeScript 6**. Pro: checks templates and
  the types shared across the API. Con: `svelte-check` does not support TypeScript 7
  yet, so the workspace stays on 6.
- **TypeScript 7 (native compiler)**. Pro: much faster. Con: breaks `svelte-check`.

### Git hooks

- **lefthook**. Pro: single binary; runs tools already pinned in `package.json`;
  parallel jobs; `{staged_files}` and `stage_fixed`; installs itself on `pnpm install`.
  Con: a binary dependency (approved explicitly in `pnpm-workspace.yaml`).
- **pre-commit**. Pro: large library of ready hooks; integrates with git-hooks.nix.
  Con: needs Python and installs its own copy of each tool, duplicating versions
  already pinned in `package.json`.
- **husky**. Pro: npm-native, simple. Con: plain shell scripts; no staged-file
  handling or parallelism without more packages.

### Environment

- **Nix flake dev shell** (`nix develop` or direnv). Pro: pins node, pnpm, hledger,
  pricehist and lefthook together. Con: contributors without Nix install those
  binaries themselves.
- **README instructions only**. Pro: nothing to learn. Con: versions drift.

## Decision

Biome; `tsc` + `svelte-check` on TypeScript 6; lefthook; pnpm workspace; Nix flake
dev shell. Checks and where they run are listed in
[standards/checks.md](/standards/checks.md).

## Consequences

- Positive: `pnpm verify` and the hooks run the same commands; commit hooks take
  well under a second.
- Negative: Svelte templates get type-checked but not linted.
- Negative: the Node test runner runs TypeScript directly (type stripping), which
  allows only erasable syntax. No `enum` or parameter properties in `server/`.
- Follow-up: revisit TypeScript 7 once `svelte-check` supports it.
