> 🤖 Drafted by AI from [tasks/task2/ai/01-task2-input.md](/tasks/task2/ai/01-task2-input.md) and [tasks/task2/ai/03-sync-and-architecture-answers.md](/tasks/task2/ai/03-sync-and-architecture-answers.md); reviewed by the author.

# 0010. Server layers, and dependencies wired by hand in one place

- Status: accepted, amended by [adr/0028-use-cases-built-once-over-their-dependencies.md](/adr/0028-use-cases-built-once-over-their-dependencies.md)
- Date: 2026-12-07
- Assignment: task2

## Context

Task 2 builds the prototype twice over the same use cases. Stage A reads a fixed test journal
into memory, and stage B adds persistent stores, git and price fetching. Routes and
business rules should not change between the two stages, only the code that talks to
hledger, DuckDB, git and pricehist. The author asked for dependency management that
helps maintenance without becoming a burden.

The server runs TypeScript through Node's type stripping, so decorators and other
non-erasable syntax are not available.

## Decision Drivers

- Stage B swaps storage and subprocess code without touching routes or use cases.
- A use case can be tested with fakes and no subprocesses.
- A reader can find where every dependency comes from without knowing a framework.
- Works under type stripping: no decorators, no `reflect-metadata`.

## Considered Options

### Option A: Layers plus a hand-written composition root

`http/` → `app/` (use cases) → `domain/`; use cases see only `ports/` (interfaces);
`adapters/` implement the ports. `main.ts` builds the adapters and passes one `Deps`
object to `createApp(deps)`. A use case is a plain function
`fn(deps: Pick<Deps, "state" | "clock">, input)`.

- Pro: no library; the wiring is ordinary code in one file.
- Pro: `Pick<Deps, …>` shows what each use case needs, and a test passes only that.
- Con: `main.ts` grows with every adapter. That is acceptable at this size.

### Option B: A DI container (awilix, tsyringe, inversify)

- Pro: automatic wiring and lifetimes (singleton, per request).
- Con: tsyringe and inversify need decorators, which type stripping does not support.
- Con: awilix resolves by parameter name, so the wiring is invisible in the code.

### Option C: Effect (`Layer`, `Context`)

- Pro: typed dependencies, typed errors, tracing and retries in one system.
- Con: every function becomes an `Effect`, which is a new programming model for a
  single-user app. This is the overengineering the author wants to avoid.

### Option D: Modules import adapters directly (singletons)

- Pro: least code.
- Con: swapping stage A for stage B, or a fake in a test, means module mocking.

### Option E: Dependencies stored in `AsyncLocalStorage`

- Pro: no parameters to pass.
- Con: a service locator. Missing dependencies fail at run time, not in the typecheck.

## Decision

Chosen: **Option A**. It meets every driver with plain TypeScript, and the stage A to
stage B switch is a change to `main.ts` only. `AsyncLocalStorage` is used, but only
for per-process context (the business process id), see
[ADR 0011](/adr/0011-logging-and-process-tracing.md).

## Consequences

- Positive: use cases test against in-memory fakes in `adapters/memory/`.
- Positive: the layer rule can be checked automatically: `domain/` and `app/` never
  import from `adapters/` or `http/`.
- Negative: `Deps` is one wide type. Use cases narrow it with `Pick`, but nothing
  stops a use case from asking for more than it needs.
- Follow-up: the import rule is enforced by a lint rule or a test (task 2 spec AC3).
