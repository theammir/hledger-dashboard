> 🤖 Drafted by AI from [tasks/task2/ai/01-task2-input.md](/tasks/task2/ai/01-task2-input.md), [tasks/task2/ai/03-sync-and-architecture-answers.md](/tasks/task2/ai/03-sync-and-architecture-answers.md) and [tasks/task2/ai/04-feedback-uuidv7-and-widgets.md](/tasks/task2/ai/04-feedback-uuidv7-and-widgets.md); reviewed by the author.

# 0011. Structured logs with a business process id carried in `AsyncLocalStorage`

- Status: accepted, amended by [adr/0022-assistant-traces-usage-and-result-feedback.md](/adr/0022-assistant-traces-usage-and-result-feedback.md)
- Date: 2026-12-07
- Assignment: task2

## Context

One business process can run across several steps and entry points. A web save is
checked, committed, pushed and ingested, and then the dashboard is notified over SSE.
A sync can be started by a webhook, a poll or a button. The assignment requires
that each such process can be traced in the logs by one id. The server is one Node
process.

## Decision Drivers

- Every log line written during a process carries the same id, including lines
  from adapters and background steps.
- No logger or id parameter threaded through every function.
- Machine-readable logs in production, readable logs in development.
- Small: no collector or extra service.

## Considered Options

### Option A: pino, with a `processId` from `AsyncLocalStorage` added to every line

A helper `runProcess(kind, fn, { processId?, causedBy? })` opens a context. The HTTP
middleware, the sync job runner and the price timer are the only callers. pino's
`mixin` reads the context and adds `processId` and `kind` to each line.

- Pro: one import (`log`) anywhere; the id appears without being passed.
- Pro: pino writes JSON lines fast; `pino-pretty` makes them readable in development.
- Con: the logger is ambient, not injected, so tests that check log output capture
  pino's destination instead of passing a fake.

### Option B: OpenTelemetry SDK (traces and spans, exported to a collector)

- Pro: an industry standard with spans, timings and propagation across services.
- Con: an SDK, an exporter and somewhere to send traces, for one process and one user.

### Option C: `console.log` with the id passed by hand

- Pro: no dependencies.
- Con: every function has to accept and forward the id; one forgotten call loses
  the trace.

### Option D: winston

- Pro: flexible transports.
- Con: slower and larger than pino, and the context mixing has to be built anyway.

## Decision

Chosen: **Option A**.

- The id is a UUIDv7 (`crypto.randomUUIDv7()` on the server, a small helper in the
  web client). Its leading timestamp makes ids sort roughly by start time and tells
  when a process began without a log lookup. An HTTP request reuses an incoming
  `X-Process-Id` header if it is a valid UUIDv7, and every response echoes it.
- The web client creates one id per user action, so the save, the push, the
  ingest and the SSE notification of one edit share it.
- A sync run that absorbed several triggers logs their ids as `causedBy`
  ([ADR 0014](/adr/0014-single-flight-sync-job.md)).
- Business steps are logged as named events with fields, for example
  `{"event": "sync.ingest.done", "revision": "…", "rows": 1200, "ms": 85}`.

## Consequences

- Positive: `jq 'select(.processId == "…")'` over the log shows one process from
  trigger to result.
- Positive: error responses carry the same id ([ADR 0012](/adr/0012-error-handling.md)),
  so a toast in the browser points at the log lines.
- Negative: work started outside `runProcess` (for example a stray `setTimeout`)
  logs without an id. Only the three entry points may start work.
- Follow-up: if the app ever spans several processes, the id maps onto a W3C
  `traceparent` trace id.
