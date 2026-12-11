> 🤖 Drafted by AI from [tasks/task2/ai/01-task2-input.md](/tasks/task2/ai/01-task2-input.md) and [tasks/task2/ai/03-sync-and-architecture-answers.md](/tasks/task2/ai/03-sync-and-architecture-answers.md); reviewed by the author.

# 0012. Typed application errors and one global error handler

- Status: accepted, amended by [adr/0026-deliberate-local-catches.md](/adr/0026-deliberate-local-catches.md)
- Date: 2026-12-07
- Assignment: task2

## Context

The assignment asks for a proper global error handler and no large try/catch blocks.
Errors come from input validation, business rules (an unknown widget, a main
currency that is an asset), conflicts (a stale widget version, a journal that
changed under the editor), failing widget SQL, and subprocesses (hledger, git,
pricehist).

## Decision Drivers

- Business code states what went wrong and does not decide HTTP status codes.
- One place turns errors into responses, and one place logs them.
- The client gets a stable error code and the process id; internals never leak.
- Little ceremony at every call site.

## Considered Options

### Option A: Throw `AppError` subclasses; Hono `app.onError` maps them

`domain/errors.ts` defines `AppError { code, details? }` with `NotFound`,
`Validation`, `Conflict`, `QueryFailed` and `Unavailable`. The global handler
maps each to a status and an `application/problem+json` body (RFC 9457):
`{ type, title, status, code, detail, processId, errors? }`.

- Pro: call sites just throw; the happy path stays linear.
- Pro: unknown errors become a generic 500 with the stack in the log only.
- Con: the types do not show which errors a function can throw.

### Option B: Result values (`neverthrow`, or a hand-written `Result<T, E>`)

- Pro: possible errors are part of the signature.
- Con: every call unwraps or maps, and thrown errors from libraries still need a
  global handler.

### Option C: Effect typed errors

- Pro: typed and composable.
- Con: same cost as in [ADR 0010](/adr/0010-layers-and-dependency-injection.md), option C.

### Option D: try/catch in each route

- Pro: explicit.
- Con: duplicated mapping and logging; this is what the assignment forbids.

## Decision

Chosen: **Option A**.

| Error         | Status  | Example                                                 |
| ------------- | ------- | ------------------------------------------------------- |
| `Validation`  | 400/422 | bad request body; `hledger check` failure with the line |
| `NotFound`    | 404     | unknown widget or journal file                          |
| `Conflict`    | 409     | stale widget version; journal changed since `If-Match`  |
| `QueryFailed` | 422     | widget SQL does not run                                 |
| `Unavailable` | 503     | hledger missing; git remote unreachable                 |

Request bodies are validated with zod schemas at the route, and a failure becomes
`Validation` with per-field `errors`. try/catch is allowed in two places only:
adapters, which turn subprocess exit codes and driver errors into `AppError`, and
the job runner, whose single boundary logs a failed run and records it as `failed`.
`unhandledRejection` and `uncaughtException` are logged, and the process exits.

## Consequences

- Positive: on the web, one `api` wrapper throws `ApiError(problem)`. A
  `<svelte:boundary>` around each widget keeps one broken query from blanking the
  dashboard, and a toast shows the `processId`.
- Positive: `rg -n 'try \{' server/src` should list only adapters and the job runner.
- Negative: which errors a function may throw is documented, not typed.
- Follow-up: zod schemas for widget definitions are shared with `web/` for editor
  validation.
