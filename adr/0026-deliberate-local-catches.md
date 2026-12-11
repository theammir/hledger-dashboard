> 🤖 Drafted by AI from [tasks/task2/ai/38-feedback-catches-and-assistant-checks.md](/tasks/task2/ai/38-feedback-catches-and-assistant-checks.md); reviewed by the author.

# 0026. Local catches are allowed when they are deliberate and marked

- Status: accepted
- Date: 2026-12-10
- Assignment: task2

## Context

This ADR changes one part of [ADR 0012](/adr/0012-error-handling.md): where an error
may be caught. ADR 0012 chose one global error handler and allowed try/catch only in
adapters and the job runner. The architecture test
(`server/test/architecture.test.ts`) enforces that by searching for `try {`. The code
has since caught errors in other places, with `.catch(…)` or a two-callback
`.then(…)`, which the test does not see:

- `server/src/app/assist.ts`: a provider error after a proposal was accepted keeps
  that proposal; every prompt's run is recorded however it ends, and the error is
  then rethrown; a failure to record the run is logged, not raised.
- `server/src/app/ingest.ts`: the ingest queue goes on after a failed ingest, while
  the caller still gets the error.
- `server/src/http/routes/sync.ts`: a webhook body that is not JSON is ignored.

Each of these is a reasonable choice, but nothing records that it was made on
purpose. On the web, ADR 0012 has no global handler: about twenty components wrap
each action in `try { … } catch (e) { showError(e) }`, the same three lines every
time.

The author's position: the global handler is the goal; catching an error locally and
rethrowing it is fine, but it must always be deliberate.

## Decision Drivers

- One place turns an error into what the user sees: the problem response on the
  server, the toast on the web.
- A local catch states what it handles and why, so a reader and a reviewer can tell
  it from an accident.
- The rule is checked by `pnpm verify`, including the forms the current test misses.
- Little ceremony: a catch that is needed costs one comment, not a new layer.

## Considered Options

### Option A: Keep ADR 0012's rule, move the catches into adapters and jobs

The assistant's run boundary becomes a job-style wrapper in `jobs/`, the ingest queue
moves to a job, and the webhook body is parsed by an adapter. The test also searches
for `.catch(` and two-callback `.then(`.

- Pro: the rule stays a rule about places, which a search checks exactly.
- Con: code moves for the sake of the rule. The assistant's prompt is a request, not
  a background job, and the webhook body is not an external system.
- Con: says nothing about the web.

### Option B: A local catch anywhere, marked with a `// Caught:` comment

A catch is allowed in any layer when it does one of these, and says which:

1. **Adds and rethrows:** records, logs or cleans up, then rethrows the same error.
2. **Translates:** turns a library's or a subprocess's error into an `AppError`
   (what adapters do today).
3. **Recovers on purpose:** a defined outcome replaces the error (a body that is not
   JSON is ignored). What it swallows is logged unless the outcome itself is the
   answer the caller expects.

Every `try {`, `.catch(` and two-callback `.then(` in `server/src` and `web/src`
(tests excluded) has a comment starting `// Caught:` on the line above it that names
the case and the reason. The architecture test fails on one without it.
`try { … } finally { … }` catches nothing and needs no comment.

On the web, a global handler for `unhandledrejection` and `error` shows the toast with
the process id, as the server's `app.onError` builds the problem response. A
component catches only where it must change its own state (a tile shows the error
inside itself, the assistant dialog keeps its prompt).

- Pro: the global handler stays the one place errors become output, on both sides.
- Pro: every exception to it is findable (`rg 'Caught:'`) and says why it exists.
- Pro: the test covers all three forms, not only `try {`.
- Con: the comment is a convention; the test checks that it is there, not that it
  is true. Review still has to read it.
- Con: an unhandled rejection on the web skips the code after the failed call, such
  as reloading the dashboard after a failed save. Those places need `finally`.

### Option C: Result values for expected failures, throws for the rest

Functions that can fail in an expected way return `Result<T, E>`; only unexpected
errors are thrown to the global handler.

- Pro: the expected failures are in the types.
- Con: this is Option B of ADR 0012, rejected there for the unwrapping at every call;
  nothing has changed that.

## Decision

Chosen: **Option B**. It keeps one global handler on each side, which is the goal, and
turns "deliberate" into something the test can see: a catch without a stated reason
fails `pnpm verify`. It needs no code to move between layers, and it covers the web,
where most of the undeliberate catches are.

This changes ADR 0012's rule "try/catch is allowed in two places only: adapters …
and the job runner" and its consequence "`rg -n 'try \{' server/src` should list
only adapters and the job runner". The rest of ADR 0012 stands.

## Consequences

- Positive: `rg -n 'Caught:'` lists every place an error does not go straight to the
  global handler, with the reason.
- Positive: the web loses about twenty identical catch blocks; a new action shows its
  errors without writing one.
- Negative / trade-off: a comment can be wrong; the test only checks that it exists.
- Negative / trade-off: web actions that must run code after a failure (reload, clear
  a busy flag) use `finally`, which is easy to forget; the double-click guards depend
  on it.
- Follow-up: the architecture test searches for `.catch(` and two-callback `.then(`
  as well as `try {`, in `server/src` and `web/src`, and requires the marker.
- Follow-up: the catches listed in the context get a `// Caught:` comment; the web
  gets the global handler, and component catches that only call `showError` are
  removed.
