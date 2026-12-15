> 🤖 Drafted by AI from [tasks/task5/bottlenecks.md](/tasks/task5/bottlenecks.md) and the author's answers in [tasks/task5/ai/04-rates-library.md](/tasks/task5/ai/04-rates-library.md); reviewed by the author.

# 0035. Daily rates move into a library with hledger injected

- Status: proposed
- Date: 2026-12-15
- Assignment: task5

## Context

Task 5 asks to move the weakest module into a library with a typed contract and its
dependencies injected. The audit ([tasks/task5/bottlenecks.md](/tasks/task5/bottlenecks.md))
names the ingest: on the 10-year journal, start-up takes 116 s, 81% of it in the
daily-rate runs, and a save is killed at 4 GB. The rate code lived in two places:
`Ledger.rates()` in `server/src/adapters/hledger/ledger.ts` wrote the probe journal,
ran hledger and parsed its JSON, and `server/src/app/ingest.ts` decided what to ask
for. ADR 0036 changes how the rates are computed; this ADR decides where that code
lives and what it may depend on.

## Decision Drivers

- AC5 of [tasks/task5/spec.md](/tasks/task5/spec.md): a separate library with a typed
  public contract; it does not import the implementations of its dependencies.
- The planning logic (which days and pairs to compute again) has many cases and must
  be testable without starting hledger.
- The server's layers (ADR 0010) and the rule that only `main.ts` builds adapters
  (ADR 0028) stay as they are.
- The Docker image runs compiled JavaScript; Node does not strip types inside
  `node_modules`.

## Considered Options

### Option A: a workspace package `packages/rates`, with hledger passed in as a function

`@hledger-dashboard/rates` holds the contract (`contract.ts`), the planning, the probe
journal and the CSV reading. Its one dependency with side effects is
`RunHledger = (args, input) => Promise<string>`, given to `createRates({ hledger,
concurrency })`. Everything else (the prices, the previous basis, the day to compute
to) is data in the request. The server's `adapters/hledger/rates.ts` passes its
`runHledger`, and `main.ts` puts the result in `Deps.rates`. The package's `Rates`
type is the port (`server/src/ports/rates.ts` re-exports it).

- Pro: the package imports nothing from the server and no process API; its unit tests
  pass a fake `RunHledger`, and one test passes the real binary.
- Pro: the clock and the cache stay out of it: the caller passes `to` and the previous
  basis, and stores what comes back. No second port for the library to call.
- Pro: errors keep their server meaning: the injected runner is the one that turns an
  exit code into `ValidationError`.
- Con: one more package to build. The Docker image needs it compiled (`dist/`), and
  the server's start command picks that build through a `compiled` export condition.

### Option B: a library that takes the `Ledger` and `Cache` ports

`createRates({ ledger, cache, clock })` reads prices and the previous rates itself and
writes the new ones.

- Pro: the ingest gets shorter.
- Con: the library would import the server's port types, or define copies of them, and
  depend on three interfaces where it needs one function.
- Con: reading 552,000 cached rows into Node to compare them costs the memory the
  change is meant to save; the comparison belongs in DuckDB, behind the cache.

### Option C: keep the code in the server, behind the existing `Ledger` port

- Pro: no packaging work.
- Con: fails AC5: the module is not a library, and its logic stays tied to the hledger
  adapter's temp files and JSON types.

## Decision

Chosen: **Option A**. It meets AC5 with the smallest contract: one function in, plain
data in and out. The planning can be tested on its own, and the server keeps its
layers: the library is called only through `Deps.rates`, built in `main.ts`.

The package is consumed as TypeScript source during development and tests (its
`default` export condition points to `src/index.ts`), and as compiled JavaScript in
the image (`node --conditions=compiled`, export `dist/index.js`).

## Consequences

- Positive: the rules of ADR 0036 are tested in `packages/rates/test/` without the
  server, including a test that an update from a previous basis gives the same rows as
  computing them all.
- Positive: `Ledger` no longer has `rates()`; the hledger adapter keeps the snapshot,
  prices and checks.
- Negative: the image's start command needs `--conditions=compiled`; without it Node
  would load the `.ts` source from `node_modules` and fail.
- Negative: `pnpm build` now builds two packages, and the Dockerfile copies the new
  package before `pnpm install`.
- Follow-up: none.
