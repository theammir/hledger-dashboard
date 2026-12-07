> 🤖 Drafted by AI from [tasks/task2/spec.md](/tasks/task2/spec.md), [tasks/task2/domain.md](/tasks/task2/domain.md) and ADRs [0010](/adr/0010-layers-and-dependency-injection.md)–[0014](/adr/0014-single-flight-sync-job.md); reviewed by the author.

# Task 2, stage A (static data): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The prototype runs every use case UC1–UC7 end to end on a fixed test journal, in the API and the web app, with layered code, logs traced by business process id, and one global error handler.

**Architecture:** `server/src` is split into `platform/` (process context, logger), `domain/` (pure rules), `ports/` (interfaces), `app/` (one function per use case), `adapters/` (hledger, DuckDB, file-system repo, in-memory state), `jobs/` (sync runner, price timer) and `http/` (Hono). `main.ts` wires stage A adapters by hand (ADR 0010). hledger output for the fixture journal is loaded into an in-memory DuckDB, and widgets are SQL plus ECharts options rendered by a small runtime in `web/` (ADR 0013).

**Tech Stack:** Node 24 (type stripping), Hono 4, zod 4, pino 10, `@duckdb/node-api`, hledger 1.52, Svelte 5, Vite, ECharts 6, `node:test`.

**Spec:** [tasks/task2/spec.md](/tasks/task2/spec.md), [tasks/task2/domain.md](/tasks/task2/domain.md), ADRs 0010–0014. Stage B (persistent stores, git, pricehist, webhook) is a separate plan.

## Global Constraints

- Enter the dev shell first: `nix develop` (provides node 24, pnpm, hledger). Every command below runs inside it.
- `server/` runs TypeScript through Node's type stripping: relative imports end in `.ts`, only erasable syntax (no `enum`, no parameter properties, no namespaces). `import type` for type-only imports (`verbatimModuleSyntax`).
- `tsconfig.base.json` has `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`; optional properties that may receive `undefined` are typed `?: T | undefined`.
- `domain/`, `ports/` and `app/` never import from `adapters/`, `http/` or `jobs/`; `domain/` never imports `app/` or `ports/` (AC3).
- `try {` appears only in `adapters/` and `jobs/` (AC5). Everything else throws `AppError` subclasses from `server/src/domain/errors.ts`.
- Process ids are UUIDv7 (ADR 0011); HTTP accepts `X-Process-Id` only if it is a valid UUIDv7 and always echoes the id used.
- Widget SQL uses DuckDB `$name` parameters; reserved names are `$from`, `$to`, `$interval`, `$currency` (ADR 0013).
- Fixtures contain generated data only; no real journal data, names, hosts or absolute paths in any committed file (AGENTS.md).
- Every path in docs and comments is root-relative.
- Commits: conventional, scoped `feat(task2): …` / `test(task2): …` / `docs(task2): …`, each with the trailer `Agent: jcode <version> (<model>)`. Run `pnpm verify` before the last commit of every task that touches code.
- `pnpm verify` = `biome check`, typecheck (server `tsc`, web `svelte-check`), tests, build.

## Deviations from the domain spec (flagged for the author, recorded in Task 15)

1. The cache has no `price` table in stage A: `hledger prices` has no JSON output, and parsing its styled text is fragile. Widgets use `rate`. Stage B adds `price` when pending prices are persisted.
2. `commodity.precision` is dropped: hledger does not report it outside amount styles, and no widget needs it.
3. The rate explorer shows several commodities indexed to 100; it shows the actual rate when its `commodity` parameter is set to one symbol (edited in the widget editor).

## Review Focus

1. **A journal path from the client that escapes the working copy** (`../`, absolute, or not listed by `hledger files`) must give 404 and write nothing. Pinned in Task 7 (`fs-repo.test.ts`) and Task 10 (`journal-app.test.ts`).
2. **Hostile or broken widget SQL** (two statements, `INSERT`, `read_text('/etc/hosts')`, a query that never ends) must give `QueryFailed` (422) within the timeout and leave the cache intact. Pinned in Task 8 (`cache.test.ts`).
3. **A commodity with no price path to the main currency** silently drops out of every total. Ingest must log `ingest.rate_missing` with the commodity and currency. Pinned in Task 8 (`ingest.test.ts`).
4. **A range with no transactions, or no income** must return rows with `null` ratios, never a division error, and tiles show `—`. Pinned in Task 9 (`presets.test.ts`) and Task 12 (`build-option.test.ts`).
5. **Two saves from the same base revision** (two tabs) must give 200 then 409, never a silent overwrite. Pinned in Task 7 (`fs-repo.test.ts`).

---

## File map

```
server/
  config/accounts.json              account roles + default currency (domain.md)
  fixtures/generate.ts              deterministic generator of the test journal
  fixtures/journal/*.journal        generated test journal, split with include
  src/
    platform/context.ts             AsyncLocalStorage process context, UUIDv7 ids
    platform/log.ts                 pino logger with processId mixin, swappable sink
    domain/errors.ts                AppError + subclasses
    domain/amount.ts                exact decimal strings from hledger mantissas
    domain/roles.ts                 accounts.json schema, role matcher
    domain/accounts.ts              account rows with parents, leaf, depth, roles
    domain/period.ts                intervals, windows, date arithmetic
    domain/widget.ts                widget definition zod schema (exported to web)
    ports/ledger.ts cache.ts state.ts repo.ts events.ts prices.ts clock.ts jobs.ts deps.ts
    adapters/hledger/{json,run,ledger}.ts
    adapters/duckdb/{schema,cache}.ts
    adapters/fs/repo.ts
    adapters/memory/{state,events}.ts
    adapters/stub/prices.ts
    adapters/system-clock.ts
    app/{ingest,settings,widgets,journal,sync,prices}.ts
    jobs/{sync-runner,price-timer}.ts
    presets/widgets.ts              the preset widget definitions
    http/{env,process-context,problem,validate,base}.ts
    http/routes/{dashboard,widgets,settings,journal,sync,prices,events}.ts
    app.ts                          createApp(deps): all routes, AppType
    main.ts                         composition root (stage A)
  test/
    support/{logs,deps,clock}.ts
    *.test.ts
web/src/
  lib/process-id.ts api.ts
  lib/widget/{format,build-option}.ts (+ .test.ts)
  components/{Dashboard,Controls,Tile,WidgetEditor,JournalEditor,SyncPanel}.svelte
  App.svelte
```

---

### Task 1: Process context, logger, application errors

**Files:**

- Create: `server/src/platform/context.ts`, `server/src/platform/log.ts`, `server/src/domain/errors.ts`
- Create: `server/test/support/logs.ts`
- Test: `server/test/platform.test.ts`
- Modify: `server/package.json` (dependency `pino`)

**Interfaces:**

- Produces: `ProcessKind`, `ProcessContext`, `newProcessId(): string`, `isProcessId(s: string): boolean`, `currentProcess(): ProcessContext | undefined`, `runProcess<T>(kind, fn, options?): Promise<T>`; `log` (pino `Logger`), `setLogSink(sink): () => void`; `AppError`, `ValidationError`, `NotFoundError`, `ConflictError`, `QueryFailedError`, `UnavailableError`, `ErrorCode`, `FieldError`; test helper `captureLogs()`.

- [ ] **Step 1: Add pino**

Run: `pnpm --filter @hledger-dashboard/server add pino@^10.4.0`

- [ ] **Step 2: Write the failing test**

`server/test/support/logs.ts`:

```ts
import { setLogSink } from "../../src/platform/log.ts";

/** Collects parsed log lines until restore() is called. */
export function captureLogs(): { lines: Array<Record<string, unknown>>; restore: () => void } {
  const lines: Array<Record<string, unknown>> = [];
  const restore = setLogSink({ write: (line) => lines.push(JSON.parse(line)) });
  return { lines, restore };
}
```

`server/test/platform.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { ConflictError, ValidationError } from "../src/domain/errors.ts";
import { currentProcess, isProcessId, newProcessId, runProcess } from "../src/platform/context.ts";
import { log } from "../src/platform/log.ts";
import { captureLogs } from "./support/logs.ts";

test("process ids are UUIDv7 and validated as such", () => {
  const id = newProcessId();
  assert.equal(isProcessId(id), true);
  assert.equal(id[14], "7");
  assert.equal(isProcessId("6f1c2c4e-8a3b-4c1d-9e2f-0a1b2c3d4e5f"), false); // v4
  assert.equal(isProcessId("not-an-id"), false);
});

test("runProcess keeps its context across awaits and timers", async () => {
  const id = newProcessId();
  const seen = await runProcess(
    "sync",
    async () => {
      await sleep(5);
      return new Promise<string | undefined>((resolve) =>
        setTimeout(() => resolve(currentProcess()?.processId), 1),
      );
    },
    { processId: id, causedBy: ["a", "b"] },
  );
  assert.equal(seen, id);
  assert.equal(currentProcess(), undefined);
});

test("every log line inside a process carries processId and kind", async () => {
  const logs = captureLogs();
  try {
    await runProcess("http", async () => log.info({ event: "inside" }), {
      processId: "01a24e71-611d-7e1f-ac94-163827fb42b1",
    });
    log.info({ event: "outside" });
  } finally {
    logs.restore();
  }
  const inside = logs.lines.find((l) => l.event === "inside");
  const outside = logs.lines.find((l) => l.event === "outside");
  assert.equal(inside?.processId, "01a24e71-611d-7e1f-ac94-163827fb42b1");
  assert.equal(inside?.kind, "http");
  assert.equal(outside?.processId, undefined);
});

test("errors carry a stable code and field errors", () => {
  const error = new ValidationError("bad", [{ path: "title", message: "required" }]);
  assert.equal(error.code, "validation");
  assert.deepEqual(error.errors, [{ path: "title", message: "required" }]);
  assert.equal(new ConflictError("stale").name, "ConflictError");
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm --filter @hledger-dashboard/server exec node --test test/platform.test.ts`
Expected: FAIL, `Cannot find module '.../src/domain/errors.ts'`.

- [ ] **Step 4: Implement**

`server/src/platform/context.ts`:

```ts
// Business-process context (ADR 0011). The three entry points (HTTP middleware,
// sync runner, price timer) open a context with runProcess(); everything they
// call, including adapters, can read it without passing it around.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUIDv7 } from "node:crypto";

export type ProcessKind = "http" | "sync" | "prices" | "startup";

export interface ProcessContext {
  readonly processId: string;
  readonly kind: ProcessKind;
  readonly causedBy?: readonly string[] | undefined;
}

const storage = new AsyncLocalStorage<ProcessContext>();
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function newProcessId(): string {
  return randomUUIDv7();
}

export function isProcessId(value: string): boolean {
  return UUID_V7.test(value);
}

export function currentProcess(): ProcessContext | undefined {
  return storage.getStore();
}

export function runProcess<T>(
  kind: ProcessKind,
  fn: () => Promise<T>,
  options: { processId?: string | undefined; causedBy?: readonly string[] | undefined } = {},
): Promise<T> {
  const context: ProcessContext = {
    processId: options.processId ?? newProcessId(),
    kind,
    causedBy: options.causedBy,
  };
  return storage.run(context, fn);
}
```

`server/src/platform/log.ts`:

```ts
// The logger is ambient rather than injected (ADR 0011): threading it through
// every function is the burden the author wanted to avoid. Tests swap the sink.
import { pino } from "pino";
import { currentProcess } from "./context.ts";

export interface LogSink {
  write(line: string): void;
}

let sink: LogSink = process.stdout;

export const log = pino(
  {
    level: process.env.LOG_LEVEL ?? "info",
    base: undefined,
    mixin() {
      const context = currentProcess();
      if (!context) return {};
      return context.causedBy
        ? { processId: context.processId, kind: context.kind, causedBy: context.causedBy }
        : { processId: context.processId, kind: context.kind };
    },
  },
  { write: (line: string) => sink.write(line) },
);

/** Replaces where log lines go; returns a function that restores the previous sink. */
export function setLogSink(next: LogSink): () => void {
  const previous = sink;
  sink = next;
  return () => {
    sink = previous;
  };
}
```

`server/src/domain/errors.ts`:

```ts
// Business code throws these; one global handler turns them into responses
// (ADR 0012). Use cases never choose HTTP status codes.
export type ErrorCode = "validation" | "not_found" | "conflict" | "query_failed" | "unavailable";

export interface FieldError {
  path: string;
  message: string;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  readonly errors: readonly FieldError[];

  constructor(
    message: string,
    errors: readonly FieldError[] = [],
    details?: Record<string, unknown>,
  ) {
    super("validation", message, details);
    this.errors = errors;
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("not_found", message, details);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("conflict", message, details);
  }
}

export class QueryFailedError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("query_failed", message, details);
  }
}

export class UnavailableError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("unavailable", message, details);
  }
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm --filter @hledger-dashboard/server exec node --test test/platform.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 6: Commit**

```bash
git add server/package.json pnpm-lock.yaml server/src/platform server/src/domain/errors.ts server/test/platform.test.ts server/test/support/logs.ts
git commit -m "feat(task2): process context, traced logger and application errors" -m "Agent: jcode <version> (<model>)"
```

---

### Task 2: HTTP shell: process middleware, problem responses, request validation

**Files:**

- Create: `server/src/http/env.ts`, `server/src/http/process-context.ts`, `server/src/http/problem.ts`, `server/src/http/validate.ts`, `server/src/http/base.ts`
- Modify: `server/src/app.ts` (build on `createBaseApp`, drop the try/catch in `/health`)
- Modify: `server/package.json` (dependencies `zod`, `@hono/standard-validator`)
- Test: `server/test/http-base.test.ts`

**Interfaces:**

- Consumes: Task 1 context, log, errors.
- Produces: `HttpEnv` (`Variables: { processId: string }`); `processContext` middleware; `onError`, `notFound`; `RequestValidationError extends ValidationError` (→ 400); `onInvalid` hook for `sValidator`; `createBaseApp()` returning `Hono<HttpEnv, {}, "/api">` with middleware and handlers installed; problem body type `Problem = { type: string; title: string; status: number; code: string; detail: string; processId: string; errors?: FieldError[]; details?: Record<string, unknown> }`.

- [ ] **Step 1: Add dependencies**

Run: `pnpm --filter @hledger-dashboard/server add zod@^4.6.7 @hono/standard-validator@^0.4.1`

- [ ] **Step 2: Write the failing test**

`server/test/http-base.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { sValidator } from "@hono/standard-validator";
import { z } from "zod";
import {
  ConflictError,
  NotFoundError,
  QueryFailedError,
  UnavailableError,
  ValidationError,
} from "../src/domain/errors.ts";
import { createBaseApp } from "../src/http/base.ts";
import { onInvalid } from "../src/http/validate.ts";
import { isProcessId } from "../src/platform/context.ts";
import { log } from "../src/platform/log.ts";
import { captureLogs } from "./support/logs.ts";

const ID = "01a24e71-611d-7e1f-ac94-163827fb42b1";

function app() {
  return createBaseApp()
    .get("/validation", () => {
      throw new ValidationError("bad content", [{ path: "x", message: "nope" }]);
    })
    .get("/not-found", () => {
      throw new NotFoundError("no such widget");
    })
    .get("/conflict", () => {
      throw new ConflictError("stale version");
    })
    .get("/query", () => {
      throw new QueryFailedError("bad sql");
    })
    .get("/unavailable", () => {
      throw new UnavailableError("hledger missing");
    })
    .get("/boom", async () => {
      log.info({ event: "before.boom" });
      throw new Error("secret internals at /some/path");
    })
    .post("/body", sValidator("json", z.object({ n: z.number() }), onInvalid), (c) =>
      c.json(c.req.valid("json")),
    );
}

const cases = [
  ["/api/validation", 422, "validation"],
  ["/api/not-found", 404, "not_found"],
  ["/api/conflict", 409, "conflict"],
  ["/api/query", 422, "query_failed"],
  ["/api/unavailable", 503, "unavailable"],
] as const;

for (const [path, status, code] of cases) {
  test(`${code} maps to ${status} problem+json with the process id`, async () => {
    const res = await app().request(path, { headers: { "X-Process-Id": ID } });
    assert.equal(res.status, status);
    assert.equal(res.headers.get("content-type"), "application/problem+json");
    assert.equal(res.headers.get("x-process-id"), ID);
    const body = await res.json();
    assert.equal(body.code, code);
    assert.equal(body.status, status);
    assert.equal(body.processId, ID);
  });
}

test("field errors are returned for validation problems", async () => {
  const body = await (await app().request("/api/validation")).json();
  assert.deepEqual(body.errors, [{ path: "x", message: "nope" }]);
});

test("an unknown error is a generic 500 and the stack stays in the log", async () => {
  const logs = captureLogs();
  let res: Response;
  try {
    res = await app().request("/api/boom", { headers: { "X-Process-Id": ID } });
  } finally {
    logs.restore();
  }
  assert.equal(res.status, 500);
  const text = await res.text();
  assert.doesNotMatch(text, /secret internals|\/some\/path|at /);
  assert.equal(JSON.parse(text).processId, ID);
  const unhandled = logs.lines.find((l) => l.event === "http.unhandled");
  assert.equal(unhandled?.processId, ID);
  assert.match(
    String((unhandled?.err as { stack?: string } | undefined)?.stack),
    /secret internals/,
  );
  assert.equal(logs.lines.find((l) => l.event === "before.boom")?.processId, ID);
});

test("an invalid body is a 400 with per-field errors", async () => {
  const res = await app().request("/api/body", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ n: "x" }),
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.code, "validation");
  assert.equal(body.errors[0].path, "n");
});

test("a missing or invalid X-Process-Id gets a fresh UUIDv7", async () => {
  for (const headers of [{}, { "X-Process-Id": "../../etc" }]) {
    const res = await app().request("/api/not-found", { headers });
    const id = res.headers.get("x-process-id") ?? "";
    assert.equal(isProcessId(id), true);
    assert.notEqual(id, "../../etc");
  }
});

test("unknown routes are 404 problems", async () => {
  const res = await app().request("/api/nope");
  assert.equal(res.status, 404);
  assert.equal((await res.json()).code, "not_found");
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm --filter @hledger-dashboard/server exec node --test test/http-base.test.ts`
Expected: FAIL, `Cannot find module '.../src/http/base.ts'`.

- [ ] **Step 4: Implement**

`server/src/http/env.ts`:

```ts
export type HttpEnv = { Variables: { processId: string } };
```

`server/src/http/process-context.ts`:

```ts
import { createMiddleware } from "hono/factory";
import { isProcessId, newProcessId, runProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { HttpEnv } from "./env.ts";

/**
 * Opens one business process per request (ADR 0011). The web client sends one
 * X-Process-Id per user action, so all requests of that action share the id.
 */
export const processContext = createMiddleware<HttpEnv>(async (c, next) => {
  const incoming = c.req.header("x-process-id");
  const processId = incoming && isProcessId(incoming) ? incoming : newProcessId();
  c.set("processId", processId);
  c.header("X-Process-Id", processId);
  await runProcess(
    "http",
    async () => {
      const started = performance.now();
      await next();
      log.info({
        event: "http.request",
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        ms: Math.round(performance.now() - started),
      });
    },
    { processId },
  );
});
```

`server/src/http/validate.ts`:

```ts
import { ValidationError } from "../domain/errors.ts";

/** A request that does not match its schema: 400, unlike content rules (422). */
export class RequestValidationError extends ValidationError {}

type PathSegment = PropertyKey | { key: PropertyKey };
type Issue = { message: string; path?: ReadonlyArray<PathSegment> | undefined };

/** Hook for sValidator(): turns schema issues into RequestValidationError. */
export function onInvalid(
  result: { success: true } | { success: false; error: ReadonlyArray<Issue> },
): void {
  if (result.success) return;
  throw new RequestValidationError(
    "The request does not match the expected shape",
    result.error.map((issue) => ({
      path: (issue.path ?? [])
        .map((segment) => String(typeof segment === "object" ? segment.key : segment))
        .join("."),
      message: issue.message,
    })),
  );
}
```

`server/src/http/problem.ts`:

```ts
import type { ErrorHandler, NotFoundHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { AppError, type ErrorCode, type FieldError, ValidationError } from "../domain/errors.ts";
import { currentProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { HttpEnv } from "./env.ts";
import { RequestValidationError } from "./validate.ts";

/** RFC 9457 problem details, plus our stable code and the process id. */
export interface Problem {
  type: string;
  title: string;
  status: number;
  code: ErrorCode | "internal";
  detail: string;
  processId: string;
  errors?: readonly FieldError[];
  details?: Readonly<Record<string, unknown>>;
}

const STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  validation: 422,
  not_found: 404,
  conflict: 409,
  query_failed: 422,
  unavailable: 503,
};

function respond(c: Parameters<ErrorHandler<HttpEnv>>[1], problem: Problem) {
  return c.body(JSON.stringify(problem), problem.status as ContentfulStatusCode, {
    "Content-Type": "application/problem+json",
  });
}

function processIdOf(c: Parameters<ErrorHandler<HttpEnv>>[1]): string {
  return c.get("processId") ?? currentProcess()?.processId ?? "";
}

export const onError: ErrorHandler<HttpEnv> = (error, c) => {
  if (error instanceof AppError) {
    const status = error instanceof RequestValidationError ? 400 : STATUS[error.code];
    log.warn({ event: "http.error", code: error.code, message: error.message });
    const problem: Problem = {
      type: "about:blank",
      title: error.name,
      status,
      code: error.code,
      detail: error.message,
      processId: processIdOf(c),
    };
    if (error instanceof ValidationError && error.errors.length > 0) problem.errors = error.errors;
    if (error.details) problem.details = error.details;
    return respond(c, problem);
  }
  log.error({ event: "http.unhandled", err: error }, "unhandled error");
  return respond(c, {
    type: "about:blank",
    title: "Internal Server Error",
    status: 500,
    code: "internal",
    detail: "Unexpected error. The server log has the details under this processId.",
    processId: processIdOf(c),
  });
};

export const notFound: NotFoundHandler<HttpEnv> = (c) =>
  respond(c, {
    type: "about:blank",
    title: "NotFoundError",
    status: 404,
    code: "not_found",
    detail: `No route for ${c.req.method} ${c.req.path}`,
    processId: processIdOf(c),
  });
```

`server/src/http/base.ts`:

```ts
import { Hono } from "hono";
import type { HttpEnv } from "./env.ts";
import { notFound, onError } from "./problem.ts";
import { processContext } from "./process-context.ts";

/** The /api app with process context and the one global error handler installed. */
export function createBaseApp() {
  const app = new Hono<HttpEnv>().basePath("/api");
  app.use(processContext);
  app.onError(onError);
  app.notFound(notFound);
  return app;
}
```

Replace `server/src/app.ts`:

```ts
import { createBaseApp } from "./http/base.ts";
import { hledgerVersion } from "./ledger/hledger.ts";

export function createApp() {
  return createBaseApp().get("/health", async (c) =>
    c.json({ ok: true as const, hledger: await hledgerVersion() }),
  );
}

/** Route types, imported by the web client for a typed `hc` client. */
export type AppType = ReturnType<typeof createApp>;
```

In `web/src/App.svelte`, replace the `{#if status.ok} … {:else} … {/if}` block with `<p>Server is up, hledger {status.hledger}.</p>` (an unavailable hledger now arrives as a problem response, caught by `{:catch}`).

- [ ] **Step 5: Run the tests**

Run: `pnpm --filter @hledger-dashboard/server test`
Expected: PASS (http-base, platform, smoke).

- [ ] **Step 6: Commit**

```bash
git add server web/src/App.svelte pnpm-lock.yaml
git commit -m "feat(task2): global error handler and per-request process context" -m "Agent: jcode <version> (<model>)"
```

---

### Task 3: Architecture check

**Files:**

- Test: `server/test/architecture.test.ts`
- Modify: `standards/checks.md` (new row)

**Interfaces:**

- Consumes: the `server/src` directory layout from the file map.
- Produces: a test that fails `pnpm verify` on a forbidden import or a `try` outside `adapters/` and `jobs/` (AC3, AC5).

- [ ] **Step 1: Write the test**

`server/test/architecture.test.ts`:

```ts
// Enforces the layer rule of ADR 0010 and the "no try/catch outside adapters
// and jobs" rule of ADR 0012, so a violation fails `pnpm verify`.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

function tsFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsFiles(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

function relativeImports(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const specs = [...text.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)];
  return specs.map((m) => relative(SRC, resolve(dirname(file), m[1] ?? "")));
}

const RULES: Record<string, string[]> = {
  domain: ["adapters/", "http/", "jobs/", "app/", "ports/"],
  ports: ["adapters/", "http/", "jobs/", "app/"],
  app: ["adapters/", "http/", "jobs/"],
};

test("domain/, ports/ and app/ respect the layer rule", () => {
  const violations: string[] = [];
  for (const [layer, forbidden] of Object.entries(RULES)) {
    for (const file of tsFiles(join(SRC, layer))) {
      for (const target of relativeImports(file)) {
        if (forbidden.some((prefix) => target.startsWith(prefix))) {
          violations.push(`${relative(SRC, file)} imports ${target}`);
        }
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("try/catch appears only in adapters/, jobs/ and platform/regex.ts", () => {
  const offenders = tsFiles(SRC)
    .map((file) => relative(SRC, file))
    // platform/regex.ts holds the one regex-validity check (Task 4): RegExp throws on bad input.
    .filter(
      (file) =>
        !file.startsWith("adapters/") && !file.startsWith("jobs/") && file !== "platform/regex.ts",
    )
    .filter((file) => /\btry\s*\{/.test(readFileSync(join(SRC, file), "utf8")));
  assert.deepEqual(offenders, []);
});
```

- [ ] **Step 2: Run it**

Run: `pnpm --filter @hledger-dashboard/server exec node --test test/architecture.test.ts`
Expected: PASS (Task 2 removed the only `try`).

- [ ] **Step 3: Prove it catches a violation, then revert**

Create `server/src/domain/tmp.ts` containing `import "../http/base.ts";`, run the test (Expected: FAIL listing `domain/tmp.ts imports http/base.ts`), then `rm server/src/domain/tmp.ts`.

- [ ] **Step 4: Document the check**

In `standards/checks.md`, add this row after "Smoke test":

```markdown
| Architecture | `node --test` in `server/` (`server/test/architecture.test.ts`) | `domain/`, `ports/` or `app/` importing adapters, HTTP or jobs (ADR 0010); `try` outside `adapters/` and `jobs/` (ADR 0012) | | ✓ |
```

and rename the "Smoke test" check name to "Tests (server)" with catches "API fails to boot, hledger missing, regressions in use cases and adapters".

- [ ] **Step 5: Commit**

```bash
git add server/test/architecture.test.ts standards/checks.md
git commit -m "test(task2): enforce the layer rule and the try/catch rule" -m "Agent: jcode <version> (<model>)"
```

---

### Task 4: Domain rules: roles, amounts, periods, widget schema

**Files:**

- Create: `server/config/accounts.json`, `server/src/platform/regex.ts`, `server/src/domain/roles.ts`, `server/src/domain/accounts.ts`, `server/src/domain/amount.ts`, `server/src/domain/period.ts`, `server/src/domain/widget.ts`
- Modify: `server/package.json` (`"exports"` gains `"./widget": "./src/domain/widget.ts"`)
- Test: `server/test/domain.test.ts`, `server/test/widget-schema.test.ts`

**Interfaces:**

- Produces:
  - `AccountsConfig = { defaultCurrency: string; roles: Record<string, string[]> }`, `parseAccountsConfig(json: unknown): AccountsConfig`, `RoleMatcher = (account: string) => string[]`, `compileRoles(config): RoleMatcher`, `REQUIRED_ROLES`.
  - `AccountRow = { name: string; parent: string | null; leaf: string; depth: number; type: string | null; roles: string[] }`, `buildAccountRows(accounts: ReadonlyArray<{ name: string; type: string | null }>, roles: RoleMatcher): AccountRow[]`.
  - `decimalString(mantissa: bigint, places: number): string`, `multiplyDecimals(a: {mantissa: bigint; places: number}, b: same): string`.
  - `Interval`, `INTERVALS`, `DateRange = { from: string; to: string }`, `WindowSpec`, `WindowChoice`, `resolveWindow(range, window): DateRange`, `windowFromChoice(choice): WindowSpec`, `isIsoDate`, `addDays`, `addMonths`.
  - `WidgetDefinitionSchema`, `GridSchema`, `WidgetOriginSchema`, `RESERVED_PARAMS`, types `WidgetDefinition`, `WidgetDefinitionInput`, `Grid`, `WidgetOrigin`, `Widget = { id: string; definition: WidgetDefinition; grid: Grid; origin: WidgetOrigin; version: number; updatedAt: string }`.

- [ ] **Step 1: Write the config file**

`server/config/accounts.json` (exactly the defaults of [tasks/task2/domain.md](/tasks/task2/domain.md)):

```json
{
  "defaultCurrency": "UAH",
  "roles": {
    "asset": ["^Assets(:|$)"],
    "liability": ["^Liabilities(:|$)"],
    "income": ["^Income(:|$)"],
    "expense": ["^Expenses(:|$)"],
    "cash": ["^Assets:Cash(:|$)", "^Assets:Bank(:|$)"],
    "savings": ["^Assets:[^:]+:Savings(:|$)"],
    "invested": ["^Assets:Invest(:|$)"],
    "tax": ["^Expenses:Taxes(:|$)"]
  }
}
```

- [ ] **Step 2: Write the failing tests**

`server/test/domain.test.ts`:

```ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildAccountRows } from "../src/domain/accounts.ts";
import { decimalString, multiplyDecimals } from "../src/domain/amount.ts";
import { ValidationError } from "../src/domain/errors.ts";
import { addMonths, resolveWindow, windowFromChoice } from "../src/domain/period.ts";
import { compileRoles, parseAccountsConfig } from "../src/domain/roles.ts";

const config = parseAccountsConfig(
  JSON.parse(readFileSync(new URL("../config/accounts.json", import.meta.url), "utf8")),
);
const rolesOf = compileRoles(config);

test("the author's accounts get the roles from domain.md", () => {
  assert.deepEqual(rolesOf("Assets:Bank:Savings"), ["asset", "cash", "savings"]);
  assert.deepEqual(rolesOf("Assets:Bank:Checking"), ["asset", "cash"]);
  assert.deepEqual(rolesOf("Assets:Cash"), ["asset", "cash"]);
  assert.deepEqual(rolesOf("Assets:Invest:Broker"), ["asset", "invested"]);
  assert.deepEqual(rolesOf("Expenses:Taxes:Income"), ["expense", "tax"]);
  assert.deepEqual(rolesOf("Liabilities:Card"), ["liability"]);
  assert.deepEqual(rolesOf("Income:Salary"), ["income"]);
  assert.deepEqual(rolesOf("Equity:Opening"), []);
  assert.deepEqual(rolesOf("AssetsX"), []);
  assert.deepEqual(rolesOf("assets:cash"), ["asset", "cash"]); // case-insensitive
});

test("an invalid pattern names its role and pattern", () => {
  assert.throws(
    () => parseAccountsConfig({ defaultCurrency: "UAH", roles: { ...config.roles, cash: ["(["] } }),
    (error: unknown) =>
      error instanceof ValidationError && /cash/.test(error.message) && /\(\[/.test(error.message),
  );
});

test("the core roles are required", () => {
  assert.throws(
    () => parseAccountsConfig({ defaultCurrency: "UAH", roles: { asset: ["^Assets"] } }),
    ValidationError,
  );
});

test("account rows include every ancestor with leaf, depth and roles", () => {
  const rows = buildAccountRows([{ name: "Assets:Bank:Savings", type: "C" }], rolesOf);
  assert.deepEqual(
    rows.map((r) => [r.name, r.parent, r.leaf, r.depth, r.type, r.roles]),
    [
      ["Assets", null, "Assets", 1, null, ["asset"]],
      ["Assets:Bank", "Assets", "Bank", 2, null, ["asset", "cash"]],
      ["Assets:Bank:Savings", "Assets:Bank", "Savings", 3, "C", ["asset", "cash", "savings"]],
    ],
  );
});

test("decimal strings are exact", () => {
  assert.equal(decimalString(-12345n, 2), "-123.45");
  assert.equal(decimalString(5n, 3), "0.005");
  assert.equal(decimalString(12345678901234567890n, 0), "12345678901234567890");
  assert.equal(decimalString(-5n, 1), "-0.5");
  assert.equal(
    multiplyDecimals({ mantissa: 3n, places: 0 }, { mantissa: 38587n, places: 2 }),
    "1157.61",
  );
});

test("windows resolve against the end of the range", () => {
  const range = { from: "2024-01-01", to: "2025-12-31" };
  assert.deepEqual(resolveWindow(range, "inherit"), range);
  assert.deepEqual(resolveWindow(range, "ytd"), { from: "2025-01-01", to: "2025-12-31" });
  assert.deepEqual(resolveWindow(range, { last: "12M" }), { from: "2025-01-01", to: "2025-12-31" });
  assert.deepEqual(resolveWindow(range, { last: "1W" }), { from: "2025-12-25", to: "2025-12-31" });
  assert.deepEqual(resolveWindow(range, { last: "3D" }), { from: "2025-12-29", to: "2025-12-31" });
  assert.deepEqual(resolveWindow(range, { last: "5Y" }), { from: "2021-01-01", to: "2025-12-31" });
  assert.deepEqual(windowFromChoice("1M"), { last: "1M" });
  assert.equal(windowFromChoice("ytd"), "ytd");
  assert.equal(addMonths("2025-03-31", -1), "2025-02-28");
  assert.throws(() => resolveWindow(range, { last: "12X" }), ValidationError);
});
```

`server/test/widget-schema.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { GridSchema, WidgetDefinitionSchema } from "../src/domain/widget.ts";

const minimal = {
  title: "Spending",
  query: { sql: "SELECT 1 AS x" },
  view: { echarts: { series: [{ type: "bar", encode: { y: "x" } }] } },
};

test("a minimal definition is valid and defaults window to inherit", () => {
  const parsed = WidgetDefinitionSchema.parse(minimal);
  assert.equal(parsed.window, "inherit");
});

test("windows, choices, params and interactions are accepted", () => {
  const parsed = WidgetDefinitionSchema.parse({
    ...minimal,
    window: { last: "12M" },
    windowChoices: ["inherit", "1W", "ytd", "5Y"],
    query: { sql: "SELECT 1", params: { prefix: "Expenses", depth: 2 } },
    interactions: { drilldown: { param: "prefix", from: "account", when: "has_children" } },
    view: { echarts: {}, seriesFor: { column: "commodity", template: { type: "line" } } },
  });
  assert.deepEqual(parsed.window, { last: "12M" });
});

test("reserved parameters cannot be redefined", () => {
  const result = WidgetDefinitionSchema.safeParse({
    ...minimal,
    query: { sql: "SELECT 1", params: { from: "x" } },
  });
  assert.equal(result.success, false);
});

test("a drill-down parameter must be declared in query.params", () => {
  const result = WidgetDefinitionSchema.safeParse({
    ...minimal,
    interactions: { drilldown: { param: "prefix", from: "account" } },
  });
  assert.equal(result.success, false);
});

test("the grid must fit 12 columns", () => {
  assert.equal(GridSchema.safeParse({ x: 8, y: 0, w: 4, h: 2 }).success, true);
  assert.equal(GridSchema.safeParse({ x: 9, y: 0, w: 4, h: 2 }).success, false);
  assert.equal(GridSchema.safeParse({ x: 0, y: 0, w: 0, h: 2 }).success, false);
});
```

- [ ] **Step 3: Run them to verify they fail**

Run: `pnpm --filter @hledger-dashboard/server exec node --test test/domain.test.ts test/widget-schema.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 4: Implement**

`server/src/platform/regex.ts` (checked: zod 4 does not catch an exception thrown inside `refine`, so the one `try` lives here, exempted by name in the architecture test of Task 3):

```ts
/** True if `pattern` is a valid regular expression. The only try/catch outside adapters and jobs. */
export function compiles(pattern: string): boolean {
  try {
    new RegExp(pattern, "i");
    return true;
  } catch {
    return false;
  }
}
```

`server/src/domain/roles.ts`:

```ts
// Account roles come from server/config/accounts.json so the author can follow
// changes to their account structure without code changes (tasks/task2/domain.md).
import { z } from "zod";
import { compiles } from "../platform/regex.ts";
import { ValidationError } from "./errors.ts";

export const REQUIRED_ROLES = ["asset", "liability", "income", "expense", "invested"] as const;

const ConfigSchema = z.object({
  defaultCurrency: z.string().min(1),
  roles: z.record(z.string().regex(/^[a-z_]+$/), z.array(z.string().min(1)).min(1)),
});

export type AccountsConfig = z.infer<typeof ConfigSchema>;
export type RoleMatcher = (account: string) => string[];

export function parseAccountsConfig(json: unknown): AccountsConfig {
  const parsed = ConfigSchema.safeParse(json);
  if (!parsed.success) {
    throw new ValidationError(
      "server/config/accounts.json is invalid",
      parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  const missing = REQUIRED_ROLES.filter((role) => !(role in parsed.data.roles));
  if (missing.length > 0) {
    throw new ValidationError(
      `server/config/accounts.json is missing roles: ${missing.join(", ")}`,
    );
  }
  for (const [role, patterns] of Object.entries(parsed.data.roles)) {
    const invalid = patterns.find((pattern) => !compiles(pattern));
    if (invalid !== undefined) {
      throw new ValidationError(`Role "${role}" has an invalid pattern: ${invalid}`, [
        { path: `roles.${role}`, message: "invalid regular expression" },
      ]);
    }
  }
  return parsed.data;
}

export function compileRoles(config: AccountsConfig): RoleMatcher {
  const compiled = Object.entries(config.roles).map(
    ([role, patterns]) => [role, patterns.map((p) => new RegExp(p, "i"))] as const,
  );
  return (account) =>
    compiled.filter(([, regexes]) => regexes.some((r) => r.test(account))).map(([role]) => role);
}
```

`server/src/domain/accounts.ts`:

```ts
import type { RoleMatcher } from "./roles.ts";

export interface AccountRow {
  name: string;
  parent: string | null;
  leaf: string;
  depth: number;
  type: string | null;
  roles: string[];
}

/**
 * hledger lists the accounts that are used or declared; drill-down also needs
 * every ancestor (Assets, Assets:Bank), so they are derived here.
 */
export function buildAccountRows(
  accounts: ReadonlyArray<{ name: string; type: string | null }>,
  rolesOf: RoleMatcher,
): AccountRow[] {
  const types = new Map<string, string | null>();
  for (const { name, type } of accounts) {
    const parts = name.split(":");
    for (let depth = 1; depth <= parts.length; depth++) {
      const ancestor = parts.slice(0, depth).join(":");
      if (!types.has(ancestor) || ancestor === name)
        types.set(ancestor, ancestor === name ? type : null);
    }
  }
  return [...types.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, type]) => {
      const parts = name.split(":");
      return {
        name,
        parent: parts.length > 1 ? parts.slice(0, -1).join(":") : null,
        leaf: parts.at(-1) ?? name,
        depth: parts.length,
        type,
        roles: rolesOf(name),
      };
    });
}
```

Note: when an ancestor is also listed by hledger with its own type, the `ancestor === name` branch keeps that type; when a later account only passes through it, the existing value is kept (`!types.has`).

`server/src/domain/amount.ts`:

```ts
/** Exact decimal string from hledger's mantissa and decimal places. */
export function decimalString(mantissa: bigint, places: number): string {
  const negative = mantissa < 0n;
  const digits = (negative ? -mantissa : mantissa).toString().padStart(places + 1, "0");
  const whole = places === 0 ? digits : digits.slice(0, -places);
  const fraction = places === 0 ? "" : `.${digits.slice(-places)}`;
  return `${negative ? "-" : ""}${whole}${fraction}`;
}

export interface Decimal {
  mantissa: bigint;
  places: number;
}

export function multiplyDecimals(a: Decimal, b: Decimal): string {
  return decimalString(a.mantissa * b.mantissa, a.places + b.places)
    .replace(/(\.\d*?)0+$/, "$1")
    .replace(/\.$/, "");
}
```

`server/src/domain/period.ts`:

```ts
import { ValidationError } from "./errors.ts";

export const INTERVALS = ["day", "week", "month", "quarter", "year"] as const;
export type Interval = (typeof INTERVALS)[number];

/** Inclusive ISO dates (YYYY-MM-DD). */
export interface DateRange {
  from: string;
  to: string;
}

export type WindowSpec = "inherit" | "ytd" | { last: string };
/** "inherit", "ytd" or <n><D|W|M|Y>, e.g. "1W", "12M", "5Y". */
export type WindowChoice = string;

export const LAST_PATTERN = /^([1-9]\d{0,2})([DWMY])$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  return ISO_DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const toIso = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  const date = toDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return toIso(date);
}

/** Adds months, clamping to the last day of the target month (Mar 31 − 1M = Feb 28). */
export function addMonths(iso: string, months: number): string {
  const date = toDate(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return toIso(date);
}

export function resolveWindow(range: DateRange, window: WindowSpec): DateRange {
  if (window === "inherit") return range;
  if (window === "ytd") return { from: `${range.to.slice(0, 4)}-01-01`, to: range.to };
  const match = LAST_PATTERN.exec(window.last);
  if (!match) throw new ValidationError(`A window must look like 12M or 1W, got "${window.last}"`);
  const n = Number(match[1]);
  const from =
    match[2] === "D"
      ? addDays(range.to, 1 - n)
      : match[2] === "W"
        ? addDays(range.to, 1 - 7 * n)
        : addDays(addMonths(range.to, match[2] === "M" ? -n : -12 * n), 1);
  return { from, to: range.to };
}

export function windowFromChoice(choice: WindowChoice): WindowSpec {
  return choice === "inherit" || choice === "ytd" ? choice : { last: choice };
}
```

`server/src/domain/widget.ts`:

```ts
// The widget format of ADR 0013. Shared with web/ (package export "./widget"),
// which validates in the editor with the same schema.
import { z } from "zod";

export const RESERVED_PARAMS = ["from", "to", "interval", "currency"] as const;
const LAST = /^([1-9]\d{0,2})([DWMY])$/;

export const WindowSchema = z.union([
  z.literal("inherit"),
  z.literal("ytd"),
  z.object({ last: z.string().regex(LAST, "use <n><D|W|M|Y>, e.g. 12M") }),
]);
export const WindowChoiceSchema = z.union([
  z.literal("inherit"),
  z.literal("ytd"),
  z.string().regex(LAST, "use inherit, ytd or <n><D|W|M|Y>"),
]);

export const GridSchema = z
  .object({
    x: z.int().min(0).max(11),
    y: z.int().min(0).max(200),
    w: z.int().min(1).max(12),
    h: z.int().min(1).max(24),
  })
  .refine((g) => g.x + g.w <= 12, { message: "x + w must fit the 12-column grid", path: ["w"] });

const ParamName = z.string().regex(/^[a-z_][a-z0-9_]*$/);
const ParamValue = z.union([z.string(), z.number()]);
const Json = z.record(z.string(), z.unknown());

export const WidgetDefinitionSchema = z
  .object({
    title: z.string().min(1).max(80),
    window: WindowSchema.default("inherit"),
    windowChoices: z.array(WindowChoiceSchema).min(2).optional(),
    query: z.object({
      sql: z.string().min(1).max(20_000),
      params: z.record(ParamName, ParamValue).optional(),
    }),
    view: z.object({
      echarts: Json,
      seriesFor: z.object({ column: z.string().min(1), template: Json }).optional(),
    }),
    interactions: z
      .object({
        drilldown: z
          .object({ param: ParamName, from: z.string().min(1), when: z.string().min(1).optional() })
          .optional(),
      })
      .optional(),
  })
  .superRefine((def, ctx) => {
    for (const name of Object.keys(def.query.params ?? {})) {
      if ((RESERVED_PARAMS as readonly string[]).includes(name)) {
        ctx.addIssue({
          code: "custom",
          path: ["query", "params", name],
          message: `$${name} is set by the dashboard`,
        });
      }
    }
    const param = def.interactions?.drilldown?.param;
    if (param !== undefined && !(param in (def.query.params ?? {}))) {
      ctx.addIssue({
        code: "custom",
        path: ["interactions", "drilldown", "param"],
        message: `declare $${param} with a default in query.params`,
      });
    }
  });

export const WidgetOriginSchema = z.enum(["preset", "user", "llm"]);

export type WidgetDefinitionInput = z.input<typeof WidgetDefinitionSchema>;
export type WidgetDefinition = z.output<typeof WidgetDefinitionSchema>;
export type Grid = z.infer<typeof GridSchema>;
export type WidgetOrigin = z.infer<typeof WidgetOriginSchema>;

export interface Widget {
  id: string;
  definition: WidgetDefinition;
  grid: Grid;
  origin: WidgetOrigin;
  version: number;
  updatedAt: string;
}
```

In `server/package.json`, set:

```json
"exports": {
  "./app": "./src/app.ts",
  "./widget": "./src/domain/widget.ts"
},
```

- [ ] **Step 5: Run the tests**

Run: `pnpm --filter @hledger-dashboard/server test`
Expected: PASS, including architecture.

- [ ] **Step 6: Commit**

```bash
git add server/config server/src/domain server/test/domain.test.ts server/test/widget-schema.test.ts server/package.json
git commit -m "feat(task2): account roles, periods and the widget schema" -m "Agent: jcode <version> (<model>)"
```

---

### Task 5: Test journal

**Files:**

- Create: `server/fixtures/generate.ts`, `server/fixtures/journal/{main,commodities,prices,2024,2025}.journal` (generated)
- Test: `server/test/fixtures.test.ts`

**Interfaces:**

- Produces: `server/fixtures/journal/main.journal`, following the author's structure (domain.md, "Test journal"): `Assets:Bank:Checking`, `Assets:Bank:Savings`, `Assets:Cash`, `Assets:Invest:Broker`, `Liabilities:Card`, `Income:Salary`, `Income:Dividends`, `Expenses:*` including `Expenses:Taxes:Income`, `Equity:Opening`; commodities UAH, USD, EUR (`kind: currency`) and VOO (`kind: asset`); prices on the 1st and 15th of each month in 2024–2025; some `!` transactions.

- [ ] **Step 1: Write the failing test**

`server/test/fixtures.test.ts`:

```ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../fixtures/journal/", import.meta.url));
const MAIN = join(DIR, "main.journal");
const hledger = (...args: string[]) =>
  execFileSync("hledger", ["-f", MAIN, ...args], { encoding: "utf8" });

test("the test journal passes hledger check and is split into files", () => {
  hledger("check");
  assert.equal(hledger("files").trim().split("\n").length, 5);
});

test("the test journal follows the author's account structure", () => {
  const accounts = hledger("accounts").trim().split("\n");
  for (const name of [
    "Assets:Bank:Checking",
    "Assets:Bank:Savings",
    "Assets:Cash",
    "Assets:Invest:Broker",
    "Liabilities:Card",
    "Income:Salary",
    "Expenses:Taxes:Income",
  ]) {
    assert.ok(accounts.includes(name), name);
  }
  assert.ok(Number(hledger("print", "--pending").match(/^\d{4}-/gm)?.length) > 0);
});

test("the generator is deterministic", () => {
  const out = mkdtempSync(join(tmpdir(), "fixture-"));
  execFileSync("node", [fileURLToPath(new URL("../fixtures/generate.ts", import.meta.url)), out]);
  for (const name of readdirSync(DIR)) {
    assert.equal(
      readFileSync(join(out, name), "utf8"),
      readFileSync(join(DIR, name), "utf8"),
      name,
    );
  }
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @hledger-dashboard/server exec node --test test/fixtures.test.ts`
Expected: FAIL, `main.journal` not found.

- [ ] **Step 3: Write the generator**

`server/fixtures/generate.ts`:

```ts
// Generates the test journal in server/fixtures/journal/ (or the directory given
// as the first argument). Deterministic: the same seed always gives the same files,
// and the files contain no real data. Run: node server/fixtures/generate.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const out = process.argv[2] ?? fileURLToPath(new URL("./journal/", import.meta.url));
mkdirSync(out, { recursive: true });

let seed = 20240101;
function random(): number {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const between = (lo: number, hi: number) => Math.round(lo + random() * (hi - lo));
const pad = (n: number) => String(n).padStart(2, "0");
const day = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const txn = (date: string, status: "*" | "!", description: string, ...postings: string[]) =>
  `${date} ${status} ${description}\n${postings.map((p) => `    ${p}`).join("\n")}\n\n`;
const header = "; Generated by server/fixtures/generate.ts. Test data only.\n\n";

writeFileSync(
  join(out, "main.journal"),
  `${header}include commodities.journal\ninclude prices.journal\ninclude 2024.journal\ninclude 2025.journal\n`,
);

writeFileSync(
  join(out, "commodities.journal"),
  `${header}commodity 1,000.00 UAH  ; kind: currency\ncommodity 1,000.00 USD  ; kind: currency\ncommodity 1,000.00 EUR  ; kind: currency\ncommodity 1.000 VOO  ; kind: asset\n`,
);

const rates = new Map<string, { usd: number; eur: number; voo: number }>();
let usd = 39.5;
let eur = 42.5;
let voo = 380;
let prices = header;
for (const y of [2024, 2025]) {
  for (let m = 1; m <= 12; m++) {
    for (const d of [1, 15]) {
      usd *= 1 + (random() - 0.45) * 0.01;
      eur *= 1 + (random() - 0.45) * 0.012;
      voo *= 1 + (random() - 0.4) * 0.03;
      prices += `P ${day(y, m, d)} USD ${usd.toFixed(2)} UAH\n`;
      prices += `P ${day(y, m, d)} EUR ${eur.toFixed(2)} UAH\n`;
      prices += `P ${day(y, m, d)} VOO ${voo.toFixed(2)} USD\n`;
    }
    rates.set(`${y}-${m}`, { usd, eur, voo });
  }
}
writeFileSync(join(out, "prices.journal"), prices);

for (const y of [2024, 2025]) {
  let body = header;
  if (y === 2024) {
    body += txn(
      day(2024, 1, 1),
      "*",
      "Opening balances",
      "Assets:Bank:Checking  80000 UAH",
      "Assets:Bank:Savings  20000 UAH",
      "Equity:Opening",
    );
  }
  for (let m = 1; m <= 12; m++) {
    const rate = rates.get(`${y}-${m}`) ?? { usd, eur, voo };
    const gross = between(110000, 125000) + (y - 2024) * 15000;
    const tax = Math.round(gross * 0.195);
    body += txn(
      day(y, m, 3),
      "*",
      "Salary",
      `Assets:Bank:Checking  ${gross - tax} UAH`,
      `Expenses:Taxes:Income  ${tax} UAH`,
      "Income:Salary",
    );
    body += txn(
      day(y, m, 5),
      "*",
      "Rent",
      "Expenses:Housing:Rent  25000 UAH",
      "Assets:Bank:Checking",
    );
    body += txn(
      day(y, m, 9),
      "*",
      "Utilities",
      `Expenses:Housing:Utilities  ${between(2500, 5000)} UAH`,
      "Assets:Bank:Checking",
    );
    let card = 0;
    for (const d of [7, 14, 21, 27]) {
      const amount = between(1500, 3000);
      card += amount;
      body += txn(
        day(y, m, d),
        random() < 0.08 ? "!" : "*",
        "Groceries",
        `Expenses:Food:Groceries  ${amount} UAH`,
        "Liabilities:Card",
      );
    }
    const restaurants = between(1000, 4000);
    card += restaurants;
    body += txn(
      day(y, m, 12),
      "*",
      "Restaurant",
      `Expenses:Food:Restaurants  ${restaurants} UAH`,
      "Liabilities:Card",
    );
    body += txn(
      day(y, m, 16),
      "*",
      "Transport",
      `Expenses:Transport  ${between(800, 2000)} UAH`,
      "Assets:Cash",
    );
    if (random() < 0.5) {
      const hobby = between(1000, 5000);
      card += hobby;
      body += txn(
        day(y, m, 18),
        "*",
        "Hobby",
        `Expenses:Fun:Hobbies  ${hobby} UAH`,
        "Liabilities:Card",
      );
    }
    if (m === 7 || m === 12) {
      const spent = between(400, 1000);
      body += txn(
        day(y, m, 20),
        random() < 0.5 ? "!" : "*",
        "Trip",
        `Expenses:Fun:Travel  ${spent} EUR @@ ${Math.round(spent * rate.eur)} UAH`,
        "Assets:Bank:Checking",
      );
    }
    body += txn(
      day(y, m, 25),
      "*",
      "Card payment",
      `Liabilities:Card  ${card - between(0, 3000)} UAH`,
      "Assets:Bank:Checking",
    );
    body += txn(
      day(y, m, 26),
      "*",
      "Cash withdrawal",
      "Assets:Cash  2000 UAH",
      "Assets:Bank:Checking",
    );
    body += txn(
      day(y, m, 27),
      "*",
      "Savings transfer",
      "Assets:Bank:Savings  5000 UAH",
      "Assets:Bank:Checking",
    );
    const units = between(1, 3);
    body += txn(
      day(y, m, 28),
      "*",
      "Buy VOO",
      `Assets:Invest:Broker  ${units} VOO @@ ${Math.round(units * rate.voo * rate.usd)} UAH`,
      "Assets:Bank:Checking",
    );
    if (m % 3 === 0) {
      body += txn(
        day(y, m, 29),
        "*",
        "Dividends",
        `Assets:Bank:Checking  ${between(500, 1500)} UAH`,
        "Income:Dividends",
      );
    }
  }
  writeFileSync(join(out, `${y}.journal`), body);
}
```

- [ ] **Step 4: Generate and run the test**

Run: `node server/fixtures/generate.ts && pnpm --filter @hledger-dashboard/server exec node --test test/fixtures.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add server/fixtures server/test/fixtures.test.ts
git commit -m "test(task2): generated test journal in the author's account structure" -m "Agent: jcode <version> (<model>)"
```

---

### Task 6: hledger adapter (Ledger port)

**Files:**

- Create: `server/src/ports/ledger.ts`, `server/src/adapters/hledger/json.ts`, `server/src/adapters/hledger/run.ts`, `server/src/adapters/hledger/ledger.ts`
- Delete: `server/src/ledger/hledger.ts`
- Modify: `server/src/app.ts` (health uses `createHledgerLedger().version()`, replaced by deps in Task 11)
- Test: `server/test/hledger.test.ts`

**Interfaces:**

- Consumes: `decimalString`, `multiplyDecimals` (Task 4), errors (Task 1).
- Produces (`server/src/ports/ledger.ts`):

```ts
export type TxnStatus = "unmarked" | "pending" | "cleared";
export type CommodityKind = "currency" | "asset";
export interface Tag {
  name: string;
  value: string;
}
export interface LedgerPosting {
  account: string;
  date: string;
  status: TxnStatus;
  commodity: string;
  amount: string;
  costCommodity: string | null;
  costAmount: string | null;
  tags: Tag[];
}
export interface LedgerTxn {
  id: number;
  date: string;
  date2: string | null;
  status: TxnStatus;
  code: string;
  description: string;
  comment: string;
  sourceFile: string;
  sourceLine: number;
  postings: LedgerPosting[];
}
export interface LedgerAccount {
  name: string;
  type: string | null;
}
export interface CommodityRow {
  symbol: string;
  kind: CommodityKind;
}
export interface LedgerSnapshot {
  txns: LedgerTxn[];
  accounts: LedgerAccount[];
  commodities: CommodityRow[];
}
export interface PriceRow {
  date: string;
  base: string;
  quote: string;
  rate: string;
}
export interface RateRow {
  date: string;
  commodity: string;
  currency: string;
  rate: number;
}
export interface RateRequest {
  commodities: readonly string[];
  currencies: readonly string[];
  from: string;
  to: string;
  extraPrices: readonly PriceRow[];
}
export interface Ledger {
  version(): Promise<string>;
  /** Throws ValidationError with hledger's message; file paths relative to the journal's directory. */
  check(mainFile: string): Promise<void>;
  /** Absolute paths of the main file and everything it includes. */
  files(mainFile: string): Promise<string[]>;
  snapshot(mainFile: string): Promise<LedgerSnapshot>;
  /** One row per day and (commodity, currency) where hledger can value the commodity. */
  rates(mainFile: string, request: RateRequest): Promise<RateRow[]>;
}
```

- `createHledgerLedger(options?: { bin?: string | undefined }): Ledger` (adapter).

- [ ] **Step 1: Write the failing test**

`server/test/hledger.test.ts`:

```ts
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createHledgerLedger } from "../src/adapters/hledger/ledger.ts";
import { UnavailableError, ValidationError } from "../src/domain/errors.ts";

const MAIN = fileURLToPath(new URL("../fixtures/journal/main.journal", import.meta.url));
const ledger = createHledgerLedger();

test("version and files", async () => {
  assert.match(await ledger.version(), /^\d+\.\d+/);
  assert.equal((await ledger.files(MAIN)).length, 5);
});

test("a missing binary is Unavailable", async () => {
  await assert.rejects(
    createHledgerLedger({ bin: "hledger-does-not-exist" }).version(),
    UnavailableError,
  );
});

test("snapshot maps transactions, exact amounts, tags and kinds", async () => {
  const snap = await ledger.snapshot(MAIN);
  assert.ok(snap.txns.length > 300);
  const salary = snap.txns.find((t) => t.description === "Salary");
  assert.equal(salary?.status, "cleared");
  assert.equal(salary?.sourceFile, "2024.journal");
  assert.match(salary?.postings[0]?.amount ?? "", /^\d+$/);
  assert.ok(snap.txns.some((t) => t.status === "pending"));
  const buy = snap.txns.find((t) => t.description === "Buy VOO")?.postings[0];
  assert.equal(buy?.commodity, "VOO");
  assert.equal(buy?.costCommodity, "UAH");
  assert.ok(buy?.tags.some((tag) => tag.name === "kind" && tag.value === "asset"));
  const kinds = Object.fromEntries(snap.commodities.map((c) => [c.symbol, c.kind]));
  assert.deepEqual(kinds, { EUR: "currency", UAH: "currency", USD: "currency", VOO: "asset" });
  const types = Object.fromEntries(snap.accounts.map((a) => [a.name, a.type]));
  assert.equal(types["Assets:Bank:Savings"], "C");
  assert.equal(types["Liabilities:Card"], "L");
});

test("rates come from hledger's valuation, one row per day", async () => {
  const rows = await ledger.rates(MAIN, {
    commodities: ["UAH", "USD", "VOO"],
    currencies: ["UAH"],
    from: "2025-06-01",
    to: "2025-06-30",
    extraPrices: [{ date: "2025-06-20", base: "USD", quote: "UAH", rate: "99.5" }],
  });
  const at = (commodity: string, date: string) =>
    rows.find((r) => r.commodity === commodity && r.date === date)?.rate;
  assert.equal(at("UAH", "2025-06-10"), 1);
  assert.equal(at("USD", "2025-06-25"), 99.5); // the pending price wins after its date
  assert.ok((at("VOO", "2025-06-10") ?? 0) > 10000); // valued through USD
  assert.equal(rows.filter((r) => r.commodity === "UAH").length, 30);
});

test("check reports the file and line, relative to the journal directory", async () => {
  const dir = mkdtempSync(join(tmpdir(), "broken-"));
  cpSync(fileURLToPath(new URL("../fixtures/journal/", import.meta.url)), dir, { recursive: true });
  writeFileSync(
    join(dir, "2025.journal"),
    "2025-01-01 broken\n    Assets:Cash  1 UAH\n    Assets:Cash  2 UAH\n",
  );
  await assert.rejects(ledger.check(join(dir, "main.journal")), (error: unknown) => {
    assert.ok(error instanceof ValidationError);
    assert.equal(error.details?.file, "2025.journal");
    assert.equal(typeof error.details?.line, "number");
    assert.doesNotMatch(error.message, new RegExp(dir));
    return true;
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @hledger-dashboard/server exec node --test test/hledger.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

Write `server/src/ports/ledger.ts` with exactly the interface block above.

`server/src/adapters/hledger/json.ts` (only the fields we read; shapes checked against hledger 1.52 `print -O json` and `bal -O json`):

```ts
export interface HQuantity {
  decimalMantissa: bigint; // parsed exactly, see parseHledgerJson
  decimalPlaces: number;
  floatingPoint: number;
}
export interface HAmount {
  acommodity: string;
  aquantity: HQuantity;
  acost: null | { tag: "UnitCost" | "TotalCost"; contents: HAmount };
}
export interface HPosting {
  paccount: string;
  pamount: HAmount[];
  pdate: string | null;
  pstatus: "Unmarked" | "Pending" | "Cleared";
  ptags: Array<[string, string]>;
}
export interface HTransaction {
  tindex: number;
  tdate: string;
  tdate2: string | null;
  tstatus: "Unmarked" | "Pending" | "Cleared";
  tcode: string;
  tdescription: string;
  tcomment: string;
  tsourcepos: Array<{ sourceName: string; sourceLine: number }>;
  tpostings: HPosting[];
}
export interface HPeriodicReport {
  prDates: Array<[{ contents: string }, { contents: string }]>;
  prRows: Array<{ prrName: string; prrAmounts: HAmount[][] }>;
}

/** JSON.parse that keeps decimalMantissa exact (it can exceed 2^53). */
export function parseHledgerJson<T>(text: string): T {
  return JSON.parse(text, (key, value, context?: { source?: string }) =>
    key === "decimalMantissa" && context?.source !== undefined ? BigInt(context.source) : value,
  ) as T;
}
```

`server/src/adapters/hledger/run.ts`:

```ts
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { UnavailableError, ValidationError } from "../../domain/errors.ts";

const exec = promisify(execFile);

/**
 * Runs hledger. A missing binary is Unavailable; a non-zero exit is a
 * ValidationError carrying hledger's message with `root` stripped from paths,
 * plus the file and line of the first location it names.
 */
export async function runHledger(
  bin: string,
  args: readonly string[],
  root?: string,
): Promise<string> {
  try {
    const { stdout } = await exec(bin, [...args], { maxBuffer: 512 * 1024 * 1024 });
    return stdout;
  } catch (error) {
    const failure = error as { code?: unknown; stderr?: unknown };
    if (failure.code === "ENOENT")
      throw new UnavailableError(`hledger binary "${bin}" was not found`);
    let message = String(failure.stderr ?? error)
      .replace(/^hledger: Error: /m, "")
      .trim();
    if (root) message = message.split(`${root}/`).join("");
    const location = /([^\s:"]+\.(?:journal|j|hledger|ledger)):(\d+)/.exec(message);
    throw new ValidationError(
      message,
      [],
      location ? { file: location[1], line: Number(location[2]) } : undefined,
    );
  }
}
```

`server/src/adapters/hledger/ledger.ts`:

```ts
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { decimalString, multiplyDecimals } from "../../domain/amount.ts";
import type {
  CommodityKind,
  Ledger,
  LedgerAccount,
  LedgerTxn,
  PriceRow,
  RateRow,
  TxnStatus,
} from "../../ports/ledger.ts";
import { type HAmount, type HPeriodicReport, type HTransaction, parseHledgerJson } from "./json.ts";
import { runHledger } from "./run.ts";

const STATUS: Record<HTransaction["tstatus"], TxnStatus> = {
  Unmarked: "unmarked",
  Pending: "pending",
  Cleared: "cleared",
};

const amountString = (a: HAmount) =>
  decimalString(a.aquantity.decimalMantissa, a.aquantity.decimalPlaces);

function costOf(a: HAmount): { costCommodity: string | null; costAmount: string | null } {
  if (!a.acost) return { costCommodity: null, costAmount: null };
  const cost = a.acost.contents;
  const total =
    a.acost.tag === "TotalCost"
      ? amountString(cost)
      : multiplyDecimals(
          { mantissa: a.aquantity.decimalMantissa, places: a.aquantity.decimalPlaces },
          { mantissa: cost.aquantity.decimalMantissa, places: cost.aquantity.decimalPlaces },
        );
  return { costCommodity: cost.acommodity, costAmount: total };
}

function toTxns(json: HTransaction[], root: string): LedgerTxn[] {
  return json.map((t) => ({
    id: t.tindex,
    date: t.tdate,
    date2: t.tdate2,
    status: STATUS[t.tstatus],
    code: t.tcode,
    description: t.tdescription,
    comment: t.tcomment.trim(),
    sourceFile: relative(root, t.tsourcepos[0]?.sourceName ?? ""),
    sourceLine: t.tsourcepos[0]?.sourceLine ?? 0,
    postings: t.tpostings.flatMap((p) =>
      p.pamount.map((a) => ({
        account: p.paccount,
        date: p.pdate ?? t.tdate,
        status: STATUS[p.pstatus],
        commodity: a.acommodity,
        amount: amountString(a),
        ...costOf(a),
        tags: p.ptags.map(([name, value]) => ({ name, value })),
      })),
    ),
  }));
}

function parseAccounts(text: string): LedgerAccount[] {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const match = /^(.*?)\s+;\s*type:\s*([A-Z])\s*$/.exec(line);
      return match
        ? { name: match[1] ?? line, type: match[2] ?? null }
        : { name: line.trim(), type: null };
    });
}

/**
 * A probe journal includes the real one and posts one unit of each commodity to
 * its own account (ADR 0006). Valuing those accounts gives daily rates; their
 * postings also inherit commodity tags, which is how `kind:` is read.
 */
async function withProbe<T>(
  mainFile: string,
  commodities: readonly string[],
  date: string,
  extraPrices: readonly PriceRow[],
  fn: (probeFile: string) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "hledger-probe-"));
  try {
    const prices = extraPrices
      .map((p) => `P ${p.date} "${p.base}" ${p.rate} "${p.quote}"`)
      .join("\n");
    await writeFile(join(dir, "pending-prices.journal"), `${prices}\n`);
    const postings = commodities
      .map((c, i) => `    (probe:c${i})   1 "${c.replaceAll('"', "")}"`)
      .join("\n");
    await writeFile(
      join(dir, "probe.journal"),
      `include ${mainFile}\ninclude pending-prices.journal\n\n${date} probe\n${postings}\n`,
    );
    return await fn(join(dir, "probe.journal"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function createHledgerLedger(options: { bin?: string | undefined } = {}): Ledger {
  const bin = options.bin ?? process.env.HLEDGER_BIN ?? "hledger";
  return {
    async version() {
      const out = await runHledger(bin, ["--version"]);
      return /hledger (\S+?),?\s/.exec(out)?.[1] ?? out.trim();
    },

    async check(mainFile) {
      await runHledger(bin, ["-f", mainFile, "check"], dirname(mainFile));
    },

    async files(mainFile) {
      const out = await runHledger(bin, ["-f", mainFile, "files"], dirname(mainFile));
      return out.split("\n").filter((line) => line.trim() !== "");
    },

    async snapshot(mainFile) {
      const root = dirname(mainFile);
      const [printed, accounts, commodities] = await Promise.all([
        runHledger(bin, ["-f", mainFile, "print", "-O", "json"], root),
        runHledger(bin, ["-f", mainFile, "accounts", "--types"], root),
        runHledger(bin, ["-f", mainFile, "commodities"], root),
      ]);
      const symbols = commodities.split("\n").filter((s) => s.trim() !== "");
      const kinds = await withProbe(mainFile, symbols, "1900-01-01", [], async (probe) => {
        const out = await runHledger(
          bin,
          ["-f", probe, "print", "acct:^probe:", "-O", "json"],
          root,
        );
        const probeTxn = parseHledgerJson<HTransaction[]>(out)[0];
        const map = new Map<string, CommodityKind>();
        for (const posting of probeTxn?.tpostings ?? []) {
          const symbol = symbols[Number(posting.paccount.slice("probe:c".length))];
          const kind = posting.ptags.find(([name]) => name === "kind")?.[1];
          if (symbol !== undefined) map.set(symbol, kind === "currency" ? "currency" : "asset");
        }
        return map;
      });
      return {
        txns: toTxns(parseHledgerJson<HTransaction[]>(printed), root),
        accounts: parseAccounts(accounts),
        commodities: symbols.map((symbol) => ({ symbol, kind: kinds.get(symbol) ?? "asset" })),
      };
    },

    async rates(mainFile, request) {
      const root = dirname(mainFile);
      const end = new Date(`${request.to}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() + 1);
      const endExclusive = end.toISOString().slice(0, 10);
      return withProbe(
        mainFile,
        request.commodities,
        request.from,
        request.extraPrices,
        async (probe) => {
          const rows: RateRow[] = [];
          for (const currency of request.currencies) {
            const out = await runHledger(
              bin,
              [
                "-f",
                probe,
                "bal",
                "^probe:",
                "-D",
                "-H",
                `--value=end,${currency}`,
                "-b",
                request.from,
                "-e",
                endExclusive,
                "-O",
                "json",
              ],
              root,
            );
            const report = parseHledgerJson<HPeriodicReport>(out);
            for (const row of report.prRows) {
              const commodity = request.commodities[Number(row.prrName.slice("probe:c".length))];
              if (commodity === undefined) continue;
              row.prrAmounts.forEach((amounts, i) => {
                const valued = amounts.find((a) => a.acommodity === currency);
                const date = report.prDates[i]?.[0].contents;
                if (valued && date)
                  rows.push({ date, commodity, currency, rate: valued.aquantity.floatingPoint });
              });
            }
          }
          return rows;
        },
      );
    },
  };
}
```

Delete `server/src/ledger/hledger.ts` and update `server/src/app.ts`:

```ts
import { createHledgerLedger } from "./adapters/hledger/ledger.ts";
import { createBaseApp } from "./http/base.ts";

const ledger = createHledgerLedger();

export function createApp() {
  return createBaseApp().get("/health", async (c) =>
    c.json({ ok: true as const, hledger: await ledger.version() }),
  );
}

/** Route types, imported by the web client for a typed `hc` client. */
export type AppType = ReturnType<typeof createApp>;
```

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @hledger-dashboard/server test`
Expected: PASS. If the `rates` test shows `USD` on 2025-06-25 ≠ 99.5, check that `pending-prices.journal` is included after the main file (later directives on the same date win).

- [ ] **Step 5: Commit**

```bash
git add -A server/src server/test/hledger.test.ts
git commit -m "feat(task2): hledger adapter: snapshot, kinds, rates, check" -m "Agent: jcode <version> (<model>)"
```

---

### Task 7: Remaining ports, in-memory adapters, file-system repo

**Files:**

- Create: `server/src/ports/{cache,state,repo,events,prices,clock,jobs,deps}.ts`
- Create: `server/src/adapters/memory/state.ts`, `server/src/adapters/memory/events.ts`, `server/src/adapters/fs/repo.ts`, `server/src/adapters/stub/prices.ts`, `server/src/adapters/system-clock.ts`
- Create: `server/test/support/clock.ts`
- Test: `server/test/memory-state.test.ts`, `server/test/fs-repo.test.ts`

**Interfaces:**

- Consumes: Tasks 1, 4, 6 types.
- Produces:

```ts
// ports/clock.ts
export interface Clock {
  today(): string;
  now(): Date;
}

// ports/cache.ts
import type { AccountRow } from "../domain/accounts.ts";
import type { CommodityRow, LedgerTxn, RateRow } from "./ledger.ts";
export type QueryParams = Readonly<Record<string, string | number>>;
export interface CacheSnapshot {
  revision: string;
  ingestedAt: string;
  txns: LedgerTxn[];
  accounts: AccountRow[];
  commodities: CommodityRow[];
  rates: RateRow[];
}
export interface QueryResult {
  columns: string[];
  rows: Array<Record<string, unknown>>;
}
export interface Cache {
  revision(): Promise<string | null>;
  /** Replaces the whole cache in one transaction; readers never see a half-built cache. */
  replace(snapshot: CacheSnapshot): Promise<void>;
  commodities(): Promise<CommodityRow[]>;
  /** Runs one read-only SELECT against the w1 views. Throws QueryFailedError. */
  query(
    sql: string,
    params: QueryParams,
    options?: { timeoutMs?: number | undefined },
  ): Promise<QueryResult>;
  /** Single SELECT that runs with LIMIT 0. Throws QueryFailedError. */
  validate(sql: string, params: QueryParams): Promise<void>;
}

// ports/state.ts
import type { Grid, Widget, WidgetDefinition, WidgetOrigin } from "../domain/widget.ts";
import type { PriceRow } from "./ledger.ts";
export interface Settings {
  mainCurrency: string;
  version: number;
}
export interface NewWidget {
  definition: WidgetDefinition;
  grid: Grid;
  origin: WidgetOrigin;
}
export type SyncTriggerKind = "webhook" | "poll" | "manual" | "save";
export interface SyncRun {
  processId: string;
  trigger: SyncTriggerKind;
  causedBy: string[];
  startedAt: string;
  finishedAt: string;
  outcome: "ok" | "skipped" | "failed";
  revision: string | null;
  errorCode: string | null;
}
export interface StateStore {
  getSettings(): Promise<Settings>;
  saveSettings(next: { mainCurrency: string }, expectedVersion: number): Promise<Settings>;
  listWidgets(): Promise<Widget[]>;
  getWidget(id: string): Promise<Widget>;
  insertWidget(widget: NewWidget): Promise<Widget>;
  updateWidget(
    id: string,
    patch: { definition: WidgetDefinition; grid: Grid },
    expectedVersion: number,
  ): Promise<Widget>;
  deleteWidget(id: string, expectedVersion: number): Promise<void>;
  addPendingPrices(rows: readonly PriceRow[]): Promise<number>;
  pendingPrices(): Promise<PriceRow[]>;
  recordSyncRun(run: SyncRun): Promise<void>;
  syncRuns(limit: number): Promise<SyncRun[]>;
}

// ports/repo.ts
export interface JournalEdit {
  path: string;
  content: string;
  baseRevision: string;
}
export interface Repo {
  /** Absolute path of the main journal in the working copy. */
  mainFile(): string;
  /** Revision id of the working copy (stage A: content hash; stage B: git HEAD). */
  head(): Promise<string>;
  /** Reads a file by path relative to the working copy. NotFound outside it. */
  readFile(path: string): Promise<string>;
  /**
   * The single writer (ADR 0007): runs one at a time. Conflict if baseRevision is
   * not the head; `check` runs on a copy with the edit applied, and only if it
   * passes is the edit written. Returns the new revision.
   */
  commitEdit(edit: JournalEdit, check: (mainFile: string) => Promise<void>): Promise<string>;
  /** Stage A: no remote, returns head(). Stage B: fetch + fast-forward. */
  fetch(): Promise<string>;
}

// ports/events.ts
export interface DashboardEvent {
  type: "revision" | "rates" | "sync";
  revision: string | null;
  processId: string;
}
export interface Events {
  publish(event: DashboardEvent): void;
  subscribe(listener: (event: DashboardEvent) => void): () => void;
}

// ports/prices.ts
import type { PriceRow } from "./ledger.ts";
export interface PriceSource {
  fetch(request: {
    pairs: ReadonlyArray<{ base: string; quote: string }>;
    date: string;
  }): Promise<PriceRow[]>;
}

// ports/jobs.ts
import type { SyncTriggerKind } from "./state.ts";
export interface SyncTrigger {
  trigger(kind: SyncTriggerKind): { running: boolean };
}

// ports/deps.ts
import type { AccountsConfig } from "../domain/roles.ts";
export interface Deps {
  ledger: Ledger;
  cache: Cache;
  state: StateStore;
  repo: Repo;
  prices: PriceSource;
  clock: Clock;
  events: Events;
  accounts: AccountsConfig;
  sync: SyncTrigger;
}
```

Adapters: `createMemoryState(options: { clock: Clock; defaultCurrency: string }): StateStore`, `createMemoryEvents(): Events`, `createFsRepo(options: { source: string; main: string }): Promise<Repo>`, `createStubPrices(table: Readonly<Record<string, string>>): PriceSource` (key `"USD/UAH"` → rate), `systemClock: Clock`; test helper `fixedClock(today: string): Clock`.

- [ ] **Step 1: Write the ports**

Create the eight `ports/*.ts` files with exactly the interface blocks above, each with its `import type` lines.

- [ ] **Step 2: Write the failing tests**

`server/test/support/clock.ts`:

```ts
import type { Clock } from "../../src/ports/clock.ts";

export function fixedClock(today: string): Clock {
  return { today: () => today, now: () => new Date(`${today}T12:00:00Z`) };
}
```

`server/test/memory-state.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryState } from "../src/adapters/memory/state.ts";
import { ConflictError, NotFoundError } from "../src/domain/errors.ts";
import { WidgetDefinitionSchema } from "../src/domain/widget.ts";
import { fixedClock } from "./support/clock.ts";

const definition = WidgetDefinitionSchema.parse({
  title: "W",
  query: { sql: "SELECT 1" },
  view: { echarts: {} },
});
const grid = { x: 0, y: 0, w: 4, h: 2 };
const state = () => createMemoryState({ clock: fixedClock("2026-01-15"), defaultCurrency: "UAH" });

test("settings start from the default currency and need the current version", async () => {
  const s = state();
  const initial = await s.getSettings();
  assert.deepEqual(initial, { mainCurrency: "UAH", version: 1 });
  const next = await s.saveSettings({ mainCurrency: "USD" }, 1);
  assert.equal(next.version, 2);
  await assert.rejects(s.saveSettings({ mainCurrency: "EUR" }, 1), ConflictError);
});

test("widgets: versions, stale writes and missing ids", async () => {
  const s = state();
  const w = await s.insertWidget({ definition, grid, origin: "user" });
  assert.equal(w.version, 1);
  assert.match(w.id, /^[0-9a-f-]{36}$/);
  const moved = await s.updateWidget(w.id, { definition, grid: { ...grid, x: 2 } }, 1);
  assert.equal(moved.version, 2);
  await assert.rejects(s.updateWidget(w.id, { definition, grid }, 1), ConflictError);
  await assert.rejects(s.deleteWidget(w.id, 1), ConflictError);
  await s.deleteWidget(w.id, 2);
  await assert.rejects(s.getWidget(w.id), NotFoundError);
});

test("pending prices are deduplicated by (date, base, quote)", async () => {
  const s = state();
  const row = { date: "2026-01-15", base: "USD", quote: "UAH", rate: "41.5" };
  assert.equal(await s.addPendingPrices([row, row]), 1);
  assert.equal(await s.addPendingPrices([{ ...row, rate: "42" }]), 0);
  assert.equal((await s.pendingPrices()).length, 1);
});
```

`server/test/fs-repo.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createFsRepo } from "../src/adapters/fs/repo.ts";
import { ConflictError, NotFoundError, ValidationError } from "../src/domain/errors.ts";

const SOURCE = fileURLToPath(new URL("../fixtures/journal/", import.meta.url));
const ok = async () => {};

test("the working copy is a copy: edits never touch the fixtures", async () => {
  const repo = await createFsRepo({ source: SOURCE, main: "main.journal" });
  assert.notEqual(repo.mainFile().startsWith(SOURCE), true);
  const head = await repo.head();
  const next = await repo.commitEdit(
    { path: "2025.journal", content: "; emptied\n", baseRevision: head },
    ok,
  );
  assert.notEqual(next, head);
  assert.equal(await repo.readFile("2025.journal"), "; emptied\n");
});

test("a stale base revision is a conflict, and the second of two concurrent saves loses", async () => {
  const repo = await createFsRepo({ source: SOURCE, main: "main.journal" });
  const head = await repo.head();
  const results = await Promise.allSettled([
    repo.commitEdit({ path: "2024.journal", content: "; a\n", baseRevision: head }, ok),
    repo.commitEdit({ path: "2024.journal", content: "; b\n", baseRevision: head }, ok),
  ]);
  assert.equal(results[0].status, "fulfilled");
  assert.equal(results[1].status, "rejected");
  assert.ok(results[1].status === "rejected" && results[1].reason instanceof ConflictError);
  assert.equal(await repo.readFile("2024.journal"), "; a\n");
});

test("a failing check leaves the working copy unchanged", async () => {
  const repo = await createFsRepo({ source: SOURCE, main: "main.journal" });
  const head = await repo.head();
  const before = await repo.readFile("2025.journal");
  await assert.rejects(
    repo.commitEdit({ path: "2025.journal", content: "garbage", baseRevision: head }, async () => {
      throw new ValidationError("broken");
    }),
    ValidationError,
  );
  assert.equal(await repo.readFile("2025.journal"), before);
  assert.equal(await repo.head(), head);
});

test("paths outside the working copy are not found", async () => {
  const repo = await createFsRepo({ source: SOURCE, main: "main.journal" });
  const head = await repo.head();
  for (const path of ["../package.json", "/etc/hosts", "a/../../x.journal"]) {
    await assert.rejects(repo.readFile(path), NotFoundError, path);
    await assert.rejects(
      repo.commitEdit({ path, content: "x", baseRevision: head }, ok),
      NotFoundError,
      path,
    );
  }
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `pnpm --filter @hledger-dashboard/server exec node --test test/memory-state.test.ts test/fs-repo.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 4: Implement the adapters**

`server/src/adapters/system-clock.ts`:

```ts
import type { Clock } from "../ports/clock.ts";

export const systemClock: Clock = {
  today: () => new Date().toISOString().slice(0, 10),
  now: () => new Date(),
};
```

`server/src/adapters/memory/events.ts`:

```ts
import type { DashboardEvent, Events } from "../../ports/events.ts";

export function createMemoryEvents(): Events {
  const listeners = new Set<(event: DashboardEvent) => void>();
  return {
    publish: (event) => {
      for (const listener of listeners) listener(event);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
```

`server/src/adapters/memory/state.ts`:

```ts
// Stage A state: lives for the life of the process (tasks/task2/spec.md, Scope).
import { randomUUIDv7 } from "node:crypto";
import { ConflictError, NotFoundError } from "../../domain/errors.ts";
import type { Widget } from "../../domain/widget.ts";
import type { Clock } from "../../ports/clock.ts";
import type { PriceRow } from "../../ports/ledger.ts";
import type { Settings, StateStore, SyncRun } from "../../ports/state.ts";

export function createMemoryState(options: { clock: Clock; defaultCurrency: string }): StateStore {
  let settings: Settings = { mainCurrency: options.defaultCurrency, version: 1 };
  const widgets = new Map<string, Widget>();
  const pending = new Map<string, PriceRow>();
  const runs: SyncRun[] = [];
  const now = () => options.clock.now().toISOString();

  const existing = (id: string): Widget => {
    const widget = widgets.get(id);
    if (!widget) throw new NotFoundError(`Widget ${id} does not exist`);
    return widget;
  };
  const expectVersion = (widget: Widget, expected: number) => {
    if (widget.version !== expected) {
      throw new ConflictError(
        `Widget "${widget.definition.title}" changed since version ${expected}`,
        {
          version: widget.version,
        },
      );
    }
  };

  return {
    getSettings: async () => settings,
    saveSettings: async (next, expectedVersion) => {
      if (settings.version !== expectedVersion) {
        throw new ConflictError("Settings changed since you loaded them", {
          version: settings.version,
        });
      }
      settings = { ...next, version: settings.version + 1 };
      return settings;
    },
    listWidgets: async () => [...widgets.values()],
    getWidget: async (id) => existing(id),
    insertWidget: async (input) => {
      const widget: Widget = { ...input, id: randomUUIDv7(), version: 1, updatedAt: now() };
      widgets.set(widget.id, widget);
      return widget;
    },
    updateWidget: async (id, patch, expectedVersion) => {
      const widget = existing(id);
      expectVersion(widget, expectedVersion);
      const next: Widget = { ...widget, ...patch, version: widget.version + 1, updatedAt: now() };
      widgets.set(id, next);
      return next;
    },
    deleteWidget: async (id, expectedVersion) => {
      expectVersion(existing(id), expectedVersion);
      widgets.delete(id);
    },
    addPendingPrices: async (rows) => {
      let added = 0;
      for (const row of rows) {
        const key = `${row.date}|${row.base}|${row.quote}`;
        if (!pending.has(key)) {
          pending.set(key, row);
          added++;
        }
      }
      return added;
    },
    pendingPrices: async () => [...pending.values()],
    recordSyncRun: async (run) => {
      runs.unshift(run);
      runs.splice(50);
    },
    syncRuns: async (limit) => runs.slice(0, limit),
  };
}
```

`server/src/adapters/stub/prices.ts`:

```ts
// Stage A stand-in for pricehist (ADR 0008): returns fixed rates for known pairs.
import type { PriceSource } from "../../ports/prices.ts";

export function createStubPrices(table: Readonly<Record<string, string>>): PriceSource {
  return {
    fetch: async ({ pairs, date }) =>
      pairs.flatMap(({ base, quote }) => {
        const rate = table[`${base}/${quote}`];
        return rate === undefined ? [] : [{ date, base, quote, rate }];
      }),
  };
}
```

`server/src/adapters/fs/repo.ts`:

```ts
// Stage A repository: a copy of the fixture journal in a temp directory, so
// saves never touch the committed fixtures. Revisions are content hashes.
// Stage B replaces this with the git working copy (ADR 0007).
import { createHash } from "node:crypto";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, normalize, relative, sep } from "node:path";
import { ConflictError, NotFoundError } from "../../domain/errors.ts";
import type { Repo } from "../../ports/repo.ts";

async function listAll(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => relative(root, join(e.parentPath, e.name)))
    .sort();
}

export async function createFsRepo(options: { source: string; main: string }): Promise<Repo> {
  const root = await mkdtemp(join(tmpdir(), "journal-"));
  await cp(options.source, root, { recursive: true });

  const inside = (path: string): string => {
    const normalized = normalize(path);
    if (isAbsolute(path) || normalized.startsWith("..") || normalized.split(sep).includes("..")) {
      throw new NotFoundError(`No journal file ${path}`);
    }
    return join(root, normalized);
  };

  const head = async (): Promise<string> => {
    const hash = createHash("sha256");
    for (const file of await listAll(root)) {
      hash
        .update(file)
        .update("\0")
        .update(await readFile(join(root, file)))
        .update("\0");
    }
    return hash.digest("hex").slice(0, 40);
  };

  // All writes go through one queue: the single writer of ADR 0007.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => undefined);
    return run;
  };

  return {
    mainFile: () => join(root, options.main),
    head,
    readFile: async (path) => {
      const absolute = inside(path);
      const known = await listAll(root);
      if (!known.includes(relative(root, absolute)))
        throw new NotFoundError(`No journal file ${path}`);
      return readFile(absolute, "utf8");
    },
    commitEdit: (edit, check) =>
      serial(async () => {
        const target = inside(edit.path);
        const current = await head();
        if (current !== edit.baseRevision) {
          throw new ConflictError("The journal changed since you opened it", { revision: current });
        }
        const staging = await mkdtemp(join(tmpdir(), "journal-staging-"));
        await cp(root, staging, { recursive: true });
        await writeFile(join(staging, relative(root, target)), edit.content);
        await check(join(staging, options.main)).finally(() =>
          rm(staging, { recursive: true, force: true }),
        );
        await writeFile(target, edit.content);
        return head();
      }),
    fetch: () => serial(head),
  };
}
```

Note: `.finally()` cleans up without a `try`; the architecture test allows `try` in adapters anyway.

- [ ] **Step 5: Run the tests**

Run: `pnpm --filter @hledger-dashboard/server test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server/src/ports server/src/adapters server/test
git commit -m "feat(task2): ports, in-memory state and the stage A journal repository" -m "Agent: jcode <version> (<model>)"
```

---

### Task 8: DuckDB cache and ingest

**Files:**

- Create: `server/src/adapters/duckdb/schema.ts`, `server/src/adapters/duckdb/cache.ts`, `server/src/app/ingest.ts`
- Modify: `server/package.json` (dependency `@duckdb/node-api`)
- Test: `server/test/cache.test.ts`, `server/test/ingest.test.ts`

**Interfaces:**

- Consumes: `Cache`, `CacheSnapshot` (Task 7), `buildAccountRows`, `compileRoles` (Task 4), `Ledger` (Task 6).
- Produces: `createDuckDbCache(): Promise<Cache>`; `ingest(deps: Pick<Deps, "ledger" | "cache" | "repo" | "state" | "clock" | "accounts">, options?: { force?: boolean | undefined }): Promise<{ revision: string; skipped: boolean }>`. Log events `ingest.done` (`revision`, `txns`, `rates`, `ms`), `ingest.skipped`, `ingest.rate_missing` (`commodity`, `currency`).

- [ ] **Step 1: Add DuckDB**

Run: `pnpm --filter @hledger-dashboard/server add @duckdb/node-api@2.0.1-r.1`

- [ ] **Step 2: Write the failing tests**

`server/test/cache.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createDuckDbCache } from "../src/adapters/duckdb/cache.ts";
import { QueryFailedError } from "../src/domain/errors.ts";
import type { CacheSnapshot } from "../src/ports/cache.ts";

const snapshot: CacheSnapshot = {
  revision: "r1",
  ingestedAt: "2026-01-15T12:00:00.000Z",
  txns: [
    {
      id: 1,
      date: "2025-01-03",
      date2: null,
      status: "pending",
      code: "",
      description: "Salary",
      comment: "",
      sourceFile: "2025.journal",
      sourceLine: 3,
      postings: [
        {
          account: "Assets:Bank:Checking",
          date: "2025-01-03",
          status: "pending",
          commodity: "USD",
          amount: "100.50",
          costCommodity: null,
          costAmount: null,
          tags: [{ name: "type", value: "C" }],
        },
        {
          account: "Income:Salary",
          date: "2025-01-03",
          status: "pending",
          commodity: "USD",
          amount: "-100.50",
          costCommodity: null,
          costAmount: null,
          tags: [],
        },
      ],
    },
  ],
  accounts: [
    {
      name: "Assets:Bank:Checking",
      parent: "Assets:Bank",
      leaf: "Checking",
      depth: 3,
      type: "C",
      roles: ["asset", "cash"],
    },
    {
      name: "Income:Salary",
      parent: "Income",
      leaf: "Salary",
      depth: 2,
      type: "R",
      roles: ["income"],
    },
  ],
  commodities: [
    { symbol: "USD", kind: "currency" },
    { symbol: "UAH", kind: "currency" },
  ],
  rates: [{ date: "2025-01-03", commodity: "USD", currency: "UAH", rate: 40 }],
};

test("replace, revision and typed rows from the w1 views", async () => {
  const cache = await createDuckDbCache();
  assert.equal(await cache.revision(), null);
  await cache.replace(snapshot);
  assert.equal(await cache.revision(), "r1");
  const { rows, columns } = await cache.query(
    "SELECT date, account, amount, tags FROM posting WHERE account = $account",
    { account: "Assets:Bank:Checking", unused: 1 },
  );
  assert.deepEqual(columns, ["date", "account", "amount", "tags"]);
  assert.deepEqual(rows, [
    {
      date: "2025-01-03",
      account: "Assets:Bank:Checking",
      amount: 100.5,
      tags: [{ name: "type", value: "C" }],
    },
  ]);
});

test("valued_postings values amounts in the requested currency", async () => {
  const cache = await createDuckDbCache();
  await cache.replace(snapshot);
  const { rows } = await cache.query(
    "SELECT account, value, roles FROM valued_postings($currency) ORDER BY account",
    { currency: "UAH" },
  );
  assert.deepEqual(rows[0], {
    account: "Assets:Bank:Checking",
    value: 4020,
    roles: ["asset", "cash"],
  });
});

test("a second replace swaps the data atomically", async () => {
  const cache = await createDuckDbCache();
  await cache.replace(snapshot);
  await cache.replace({ ...snapshot, revision: "r2", txns: [] });
  assert.equal(await cache.revision(), "r2");
  assert.deepEqual((await cache.query("SELECT count(*) AS n FROM posting", {})).rows, [{ n: 0 }]);
});

for (const [name, sql] of [
  ["two statements", "SELECT 1; SELECT 2"],
  [
    "a write",
    "INSERT INTO store.txn VALUES (9, DATE '2025-01-01', NULL, 'cleared', '', '', '', '', 1)",
  ],
  ["a DDL statement", "CREATE TABLE x (y INT)"],
  ["a file read", "SELECT * FROM read_text('/etc/hosts')"],
  ["a syntax error", "SELEC 1"],
  ["a missing parameter", "SELECT $nope AS x"],
] as const) {
  test(`${name} is rejected with QueryFailed`, async () => {
    const cache = await createDuckDbCache();
    await cache.replace(snapshot);
    await assert.rejects(cache.query(sql, {}), QueryFailedError);
    await assert.rejects(cache.validate(sql, {}), QueryFailedError);
    assert.equal(await cache.revision(), "r1");
  });
}

test("a runaway query is interrupted at the timeout", async () => {
  const cache = await createDuckDbCache();
  const started = Date.now();
  await assert.rejects(
    cache.query("SELECT count(*) FROM range(10000000000) a, range(1000) b", {}, { timeoutMs: 100 }),
    (error: unknown) => error instanceof QueryFailedError && /100 ms/.test(error.message),
  );
  assert.ok(Date.now() - started < 3000);
});

test("validate runs the query with LIMIT 0", async () => {
  const cache = await createDuckDbCache();
  await cache.replace(snapshot);
  await cache.validate("SELECT * FROM posting WHERE date >= $from", { from: "2025-01-01" });
});
```

`server/test/ingest.test.ts`:

```ts
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createDuckDbCache } from "../src/adapters/duckdb/cache.ts";
import { createFsRepo } from "../src/adapters/fs/repo.ts";
import { createHledgerLedger } from "../src/adapters/hledger/ledger.ts";
import { createMemoryState } from "../src/adapters/memory/state.ts";
import { ingest } from "../src/app/ingest.ts";
import { parseAccountsConfig } from "../src/domain/roles.ts";
import { fixedClock } from "./support/clock.ts";
import { captureLogs } from "./support/logs.ts";

const accounts = parseAccountsConfig(
  JSON.parse(readFileSync(new URL("../config/accounts.json", import.meta.url), "utf8")),
);

async function depsFor(source: string) {
  const clock = fixedClock("2026-01-15");
  return {
    ledger: createHledgerLedger(),
    cache: await createDuckDbCache(),
    repo: await createFsRepo({ source, main: "main.journal" }),
    state: createMemoryState({ clock, defaultCurrency: "UAH" }),
    clock,
    accounts,
  };
}

const FIXTURE = fileURLToPath(new URL("../fixtures/journal/", import.meta.url));

test("ingest loads the fixture with roles and daily rates for every currency", async () => {
  const deps = await depsFor(FIXTURE);
  const result = await ingest(deps);
  assert.equal(result.skipped, false);
  const q = async (sql: string) => (await deps.cache.query(sql, {})).rows;
  assert.ok(Number((await q("SELECT count(*) AS n FROM txn"))[0]?.n) > 300);
  assert.deepEqual(await q("SELECT roles FROM account WHERE name = 'Assets:Bank:Savings'"), [
    { roles: ["asset", "cash", "savings"] },
  ]);
  assert.deepEqual(await q("SELECT DISTINCT currency FROM rate ORDER BY 1"), [
    { currency: "EUR" },
    { currency: "UAH" },
    { currency: "USD" },
  ]);
  assert.deepEqual(await q("SELECT max(date) AS d FROM rate"), [{ d: "2026-01-15" }]);
});

test("ingesting the same revision again is skipped unless forced", async () => {
  const deps = await depsFor(FIXTURE);
  await ingest(deps);
  assert.equal((await ingest(deps)).skipped, true);
  assert.equal((await ingest(deps, { force: true })).skipped, false);
});

test("a commodity without a price path is reported", async () => {
  const dir = mkdtempSync(join(tmpdir(), "norate-"));
  writeFileSync(
    join(dir, "main.journal"),
    "commodity UAH  ; kind: currency\n\n2025-01-01 * Gift\n    Assets:Cash  1 GOLD\n    Income:Gift  -1 GOLD\n\n2025-01-02 * Pay\n    Assets:Cash  5 UAH\n    Income:Salary\n",
  );
  const deps = await depsFor(dir);
  const logs = captureLogs();
  try {
    await ingest(deps);
  } finally {
    logs.restore();
  }
  const missing = logs.lines.filter((l) => l.event === "ingest.rate_missing");
  assert.deepEqual(
    missing.map((l) => [l.commodity, l.currency]),
    [["GOLD", "UAH"]],
  );
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `pnpm --filter @hledger-dashboard/server exec node --test test/cache.test.ts test/ingest.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 4: Implement**

`server/src/adapters/duckdb/schema.ts`:

```ts
// Column-level schema of tasks/task2/domain.md. Data lives in `store`; ingest
// loads `staging` first and swaps in one transaction. Widgets see only the
// read-only views in `w1`, so an incompatible change can ship as `w2`.
const tables = (schema: string, keys: boolean) => `
CREATE TABLE ${schema}.revision (sha VARCHAR ${keys ? "PRIMARY KEY" : ""}, ingested_at TIMESTAMP NOT NULL);
CREATE TABLE ${schema}.txn (
  id INTEGER ${keys ? "PRIMARY KEY" : ""}, date DATE NOT NULL, date2 DATE, status VARCHAR NOT NULL,
  code VARCHAR, description VARCHAR, comment VARCHAR, source_file VARCHAR, source_line INTEGER);
CREATE TABLE ${schema}.posting (
  id INTEGER ${keys ? "PRIMARY KEY" : ""}, txn_id INTEGER NOT NULL, date DATE NOT NULL,
  account VARCHAR NOT NULL, commodity VARCHAR NOT NULL, amount DECIMAL(38,10) NOT NULL,
  cost_commodity VARCHAR, cost_amount DECIMAL(38,10), status VARCHAR NOT NULL,
  tags STRUCT(name VARCHAR, value VARCHAR)[] NOT NULL);
CREATE TABLE ${schema}.account (
  name VARCHAR ${keys ? "PRIMARY KEY" : ""}, parent VARCHAR, leaf VARCHAR NOT NULL,
  depth INTEGER NOT NULL, type VARCHAR, roles VARCHAR[] NOT NULL);
CREATE TABLE ${schema}.commodity (symbol VARCHAR ${keys ? "PRIMARY KEY" : ""}, kind VARCHAR NOT NULL);
CREATE TABLE ${schema}.rate (
  date DATE NOT NULL, commodity VARCHAR NOT NULL, currency VARCHAR NOT NULL, rate DOUBLE NOT NULL
  ${keys ? ", PRIMARY KEY (date, commodity, currency)" : ""});`;

export const TABLES = ["revision", "txn", "posting", "account", "commodity", "rate"] as const;

export const SCHEMA_SQL = `
CREATE SCHEMA store; CREATE SCHEMA staging; CREATE SCHEMA w1;
${tables("store", true)}
${tables("staging", false)}
${TABLES.map((t) => `CREATE VIEW w1.${t} AS SELECT * FROM store.${t};`).join("\n")}
CREATE MACRO w1.valued_postings(cur) AS TABLE
  SELECT p.*, a.type AS account_type, a.roles, CAST(p.amount AS DOUBLE) * r.rate AS value
  FROM store.posting p
  JOIN store.account a ON a.name = p.account
  JOIN store.rate r ON r.date = p.date AND r.commodity = p.commodity AND r.currency = cur;
`;
```

`server/src/adapters/duckdb/cache.ts`:

```ts
import {
  type DuckDBAppender,
  type DuckDBConnection,
  DuckDBInstance,
  listValue,
  StatementType,
  structValue,
} from "@duckdb/node-api";
import { QueryFailedError } from "../../domain/errors.ts";
import type { Cache, CacheSnapshot, QueryParams, QueryResult } from "../../ports/cache.ts";
import { SCHEMA_SQL, TABLES } from "./schema.ts";

const DEFAULT_TIMEOUT_MS = 5000;

/** DuckDB values to JSON-safe values: dates as YYYY-MM-DD, bigints as numbers. */
function plain(value: unknown): unknown {
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Date) {
    const iso = value.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
  }
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  }
  return value;
}

function referencedParams(sql: string, params: QueryParams): Record<string, string | number> {
  const names = new Set([...sql.matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1] ?? ""));
  const bound: Record<string, string | number> = {};
  for (const name of names) {
    const value = params[name];
    if (value === undefined)
      throw new QueryFailedError(`The query uses $${name}, which has no value`);
    bound[name] = value;
  }
  return bound;
}

function failure(error: unknown): QueryFailedError {
  if (error instanceof QueryFailedError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new QueryFailedError(message.split("\n")[0] ?? message);
}

export async function createDuckDbCache(): Promise<Cache> {
  // No file access for any query; lock_configuration stops a query from turning it back on.
  const instance = await DuckDBInstance.create(":memory:", {
    enable_external_access: "false",
    autoinstall_known_extensions: "false",
    autoload_known_extensions: "false",
  });
  const writer = await instance.connect();
  await writer.run(SCHEMA_SQL);
  await writer.run("SET lock_configuration = true");

  async function readOnly<T>(fn: (connection: DuckDBConnection) => Promise<T>): Promise<T> {
    const connection = await instance.connect();
    try {
      await connection.run("SET search_path = 'w1'");
      return await fn(connection);
    } finally {
      connection.closeSync();
    }
  }

  async function prepareSelect(connection: DuckDBConnection, sql: string) {
    try {
      const statements = await connection.extractStatements(sql);
      if (statements.count !== 1)
        throw new QueryFailedError("A widget query must be exactly one statement");
      const prepared = await statements.prepare(0);
      if (prepared.statementType !== StatementType.SELECT) {
        throw new QueryFailedError("A widget query must be a SELECT");
      }
      return prepared;
    } catch (error) {
      throw failure(error);
    }
  }

  async function run(sql: string, params: QueryParams, timeoutMs: number): Promise<QueryResult> {
    return readOnly(async (connection) => {
      const bound = referencedParams(sql, params);
      const prepared = await prepareSelect(connection, sql);
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        connection.interrupt();
      }, timeoutMs);
      try {
        prepared.bind(bound);
        const reader = await prepared.runAndReadAll();
        return {
          columns: reader.columnNames(),
          rows: reader.getRowObjectsJS().map((row) => plain(row) as Record<string, unknown>),
        };
      } catch (error) {
        throw timedOut
          ? new QueryFailedError(`The query ran longer than ${timeoutMs} ms`)
          : failure(error);
      } finally {
        clearTimeout(timer);
      }
    });
  }

  async function append(table: string, rows: unknown[][]): Promise<void> {
    const appender: DuckDBAppender = await writer.createAppender(table, "staging");
    for (const row of rows) {
      for (const value of row) {
        if (value === null) appender.appendNull();
        else if (typeof value === "number") {
          if (Number.isInteger(value) && table !== "rate") appender.appendInteger(value);
          else appender.appendDouble(value);
        } else if (typeof value === "string") appender.appendVarchar(value);
        else appender.appendValue(value as Parameters<DuckDBAppender["appendValue"]>[0]);
      }
      appender.endRow();
    }
    appender.closeSync();
  }

  return {
    async revision() {
      const reader = await writer.runAndReadAll("SELECT sha FROM store.revision");
      return (reader.getRowObjectsJS()[0]?.sha as string | undefined) ?? null;
    },

    async replace(snapshot: CacheSnapshot) {
      for (const table of TABLES) await writer.run(`DELETE FROM staging.${table}`);
      await append("revision", [[snapshot.revision, snapshot.ingestedAt]]);
      await append(
        "txn",
        snapshot.txns.map((t) => [
          t.id,
          t.date,
          t.date2,
          t.status,
          t.code,
          t.description,
          t.comment,
          t.sourceFile,
          t.sourceLine,
        ]),
      );
      let postingId = 0;
      await append(
        "posting",
        snapshot.txns.flatMap((t) =>
          t.postings.map((p) => [
            ++postingId,
            t.id,
            p.date,
            p.account,
            p.commodity,
            p.amount,
            p.costCommodity,
            p.costAmount,
            p.status,
            listValue(p.tags.map((tag) => structValue({ name: tag.name, value: tag.value }))),
          ]),
        ),
      );
      await append(
        "account",
        snapshot.accounts.map((a) => [
          a.name,
          a.parent,
          a.leaf,
          a.depth,
          a.type,
          listValue(a.roles),
        ]),
      );
      await append(
        "commodity",
        snapshot.commodities.map((c) => [c.symbol, c.kind]),
      );
      await append(
        "rate",
        snapshot.rates.map((r) => [r.date, r.commodity, r.currency, r.rate]),
      );
      await writer.run(
        `BEGIN TRANSACTION;
         ${TABLES.map((t) => `DELETE FROM store.${t}; INSERT INTO store.${t} SELECT * FROM staging.${t};`).join("\n")}
         COMMIT;`,
      );
    },

    async commodities() {
      const reader = await writer.runAndReadAll(
        "SELECT symbol, kind FROM store.commodity ORDER BY symbol",
      );
      return reader.getRowObjectsJS() as Array<{ symbol: string; kind: "currency" | "asset" }>;
    },

    query: (sql, params, options) => run(sql, params, options?.timeoutMs ?? DEFAULT_TIMEOUT_MS),

    async validate(sql, params) {
      await run(`SELECT * FROM (${sql}) AS widget_query LIMIT 0`, params, DEFAULT_TIMEOUT_MS);
      await readOnly((connection) => prepareSelect(connection, sql));
    },
  };
}
```

If `COMMIT` fails mid-way the transaction rolls back and `store` keeps the previous revision; `replace` then rejects with the DuckDB error, which ingest lets propagate to its caller.

`server/src/app/ingest.ts`:

```ts
import { buildAccountRows } from "../domain/accounts.ts";
import { compileRoles } from "../domain/roles.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";

type IngestDeps = Pick<Deps, "ledger" | "cache" | "repo" | "state" | "clock" | "accounts">;

/**
 * Brings the cache up to the working copy's revision (ADR 0014, step 2).
 * Keyed by revision: the same revision is skipped unless forced, which UC7 does
 * because new pending prices change the rates but not the revision.
 */
export async function ingest(
  deps: IngestDeps,
  options: { force?: boolean | undefined } = {},
): Promise<{ revision: string; skipped: boolean }> {
  const started = performance.now();
  const revision = await deps.repo.head();
  if (!options.force && (await deps.cache.revision()) === revision) {
    log.info({ event: "ingest.skipped", revision });
    return { revision, skipped: true };
  }
  const mainFile = deps.repo.mainFile();
  const snapshot = await deps.ledger.snapshot(mainFile);
  const commodities = snapshot.commodities.map((c) => c.symbol);
  const currencies = snapshot.commodities.filter((c) => c.kind === "currency").map((c) => c.symbol);
  const firstDate = snapshot.txns.reduce(
    (min, t) => (t.date < min ? t.date : min),
    deps.clock.today(),
  );
  const rates = await deps.ledger.rates(mainFile, {
    commodities,
    currencies,
    from: firstDate,
    to: deps.clock.today(),
    extraPrices: await deps.state.pendingPrices(),
  });

  const valued = new Set(rates.map((r) => `${r.commodity}|${r.currency}`));
  const used = new Set(snapshot.txns.flatMap((t) => t.postings.map((p) => p.commodity)));
  for (const commodity of used) {
    for (const currency of currencies) {
      if (!valued.has(`${commodity}|${currency}`)) {
        log.warn({ event: "ingest.rate_missing", commodity, currency });
      }
    }
  }

  await deps.cache.replace({
    revision,
    ingestedAt: deps.clock.now().toISOString(),
    txns: snapshot.txns,
    accounts: buildAccountRows(snapshot.accounts, compileRoles(deps.accounts)),
    commodities: snapshot.commodities,
    rates,
  });
  log.info({
    event: "ingest.done",
    revision,
    txns: snapshot.txns.length,
    rates: rates.length,
    ms: Math.round(performance.now() - started),
  });
  return { revision, skipped: false };
}
```

- [ ] **Step 5: Run the tests**

Run: `pnpm --filter @hledger-dashboard/server test`
Expected: PASS. If `appendInteger` rejects `txn.id` beyond 2^31, switch that column to `BIGINT` and `appendBigInt(BigInt(v))`.

- [ ] **Step 6: Commit**

```bash
git add server/package.json pnpm-lock.yaml server/src/adapters/duckdb server/src/app/ingest.ts server/test/cache.test.ts server/test/ingest.test.ts
git commit -m "feat(task2): in-memory DuckDB cache with guarded widget queries, and ingest" -m "Agent: jcode <version> (<model>)"
```

---

### Task 9: Preset widgets, widget and settings use cases

**Files:**

- Create: `server/src/presets/widgets.ts`, `server/src/app/settings.ts`, `server/src/app/widgets.ts`
- Create: `server/test/support/deps.ts`
- Test: `server/test/presets.test.ts`, `server/test/widgets-app.test.ts`

**Interfaces:**

- Consumes: everything from Tasks 4–8.
- Produces:
  - `PRESETS: ReadonlyArray<{ key: string; definition: WidgetDefinitionInput; grid: Grid }>` (keys `stats`, `netWorth`, `bigNetWorth`, `bigInvested`, `savingsRate`, `cashflow`, `spending`, `rates`).
  - `getSettings(deps)`, `setMainCurrency(deps, { currency: string; version: number }): Promise<Settings>`.
  - `listWidgets(deps)`, `createWidget(deps, { definition: WidgetDefinitionInput; grid: Grid; origin?: WidgetOrigin }): Promise<Widget>`, `updateWidget(deps, id, { definition; grid; version })`, `deleteWidget(deps, id, version)`, `seedPresets(deps): Promise<number>`.
  - `WidgetDataRequest = { from: string; to: string; interval: Interval; window?: WindowChoice | undefined; params?: Record<string, string | number> | undefined }`; `runWidgetQuery(deps, id, request): Promise<{ columns: string[]; rows: Array<Record<string, unknown>>; params: Record<string, string | number>; revision: string | null }>`.
  - Test helper `createTestDeps(): Promise<Deps & { stop(): void }>` with the fixture repo, in-memory cache and state, `fixedClock("2026-01-15")`, stub prices `{ "USD/UAH": "41.50", "EUR/UAH": "45.10" }`, a real sync runner (Task 10; until then, `sync: { trigger: () => ({ running: false }) }`), ingested and seeded.

- [ ] **Step 1: Write the presets**

`server/src/presets/widgets.ts` (SQL follows the formulas of [tasks/task2/domain.md](/tasks/task2/domain.md); balances use the end-of-period rate, flows the posting-date rate):

```ts
// The preset dashboard (tasks/task2/spec.md). These are ordinary widget
// definitions (ADR 0013): the author can edit or delete them like any other.
import type { Grid, WidgetDefinitionInput } from "../domain/widget.ts";

const periods = `
  periods AS (
    SELECT b::DATE AS start,
           least((b + ('1 ' || $interval)::INTERVAL - INTERVAL 1 DAY)::DATE, $to::DATE) AS end
    FROM generate_series(date_trunc($interval, $from::DATE), $to::DATE, ('1 ' || $interval)::INTERVAL) AS g(b)
  )`;

/** net worth, invested and owed at the end of each period, valued that day. */
const balances = `
  WITH ${periods},
  holdings AS (
    SELECT pe.end, p.commodity, a.roles, sum(p.amount) AS qty
    FROM periods pe
    JOIN posting p ON p.date <= pe.end
    JOIN account a ON a.name = p.account
    WHERE list_has_any(a.roles, ['asset', 'liability'])
    GROUP BY ALL
  ),
  valued AS (
    SELECT h.end, h.roles, h.qty * r.rate AS v
    FROM holdings h
    JOIN rate r ON r.date = h.end AND r.commodity = h.commodity AND r.currency = $currency
  )
  SELECT strftime(pe.end, '%Y-%m-%d') AS date,
         round(coalesce(sum(v), 0), 2) AS net_worth,
         round(coalesce(sum(v) FILTER (WHERE list_contains(roles, 'invested')), 0), 2) AS invested,
         round(coalesce(-sum(v) FILTER (WHERE list_contains(roles, 'liability')), 0), 2) AS owed
  FROM periods pe LEFT JOIN valued ON valued.end = pe.end
  GROUP BY pe.end ORDER BY pe.end`;

/** earned, spent, invested flow per period, valued on the posting date. */
const flows = `
  WITH ${periods},
  v AS (SELECT * FROM valued_postings($currency) WHERE date BETWEEN $from AND $to),
  per AS (
    SELECT pe.start, pe.end,
      coalesce(-sum(v.value) FILTER (WHERE list_contains(v.roles, 'income')), 0) AS earned,
      coalesce(sum(v.value) FILTER (WHERE list_contains(v.roles, 'expense')), 0) AS spent,
      coalesce(sum(v.value) FILTER (WHERE list_contains(v.roles, 'invested')), 0) AS invested
    FROM periods pe LEFT JOIN v ON v.date BETWEEN pe.start AND pe.end
    GROUP BY ALL
  )`;

const axisMoney = { type: "value", axisLabel: { formatter: "$fmt:compact" } };

function bigNumber(
  title: string,
  column: "net_worth" | "invested",
  color: string,
): WidgetDefinitionInput {
  return {
    title,
    window: { last: "12M" },
    query: { sql: balances },
    view: {
      echarts: {
        grid: { left: 0, right: 0, top: "55%", bottom: 0 },
        xAxis: { type: "category", show: false, boundaryGap: false },
        yAxis: { type: "value", show: false, scale: true },
        graphic: [
          {
            type: "text",
            left: 8,
            top: 4,
            style: {
              text: `{{last.${column}|money}}`,
              fontSize: 28,
              fontWeight: "bold",
              fill: "#eee",
            },
          },
        ],
        series: [
          {
            type: "line",
            encode: { x: "date", y: column },
            symbol: "none",
            smooth: true,
            lineStyle: { color },
            areaStyle: { color, opacity: 0.25 },
          },
        ],
      },
    },
  };
}

export const PRESETS: ReadonlyArray<{
  key: string;
  definition: WidgetDefinitionInput;
  grid: Grid;
}> = [
  {
    key: "stats",
    grid: { x: 0, y: 0, w: 3, h: 4 },
    definition: {
      title: "Journal",
      query: {
        sql: `SELECT count(*) AS txns,
                     count(*) FILTER (WHERE status = 'pending') AS unresolved,
                     strftime(min(date), '%Y-%m-%d') AS first,
                     strftime(max(date), '%Y-%m-%d') AS last
              FROM txn WHERE date BETWEEN $from AND $to`,
      },
      view: {
        echarts: {
          graphic: [
            {
              type: "text",
              left: 8,
              top: 4,
              style: { text: "Transactions", fill: "#888", fontSize: 12 },
            },
            {
              type: "text",
              left: 8,
              top: 20,
              style: { text: "{{last.txns}}", fill: "#eee", fontSize: 26, fontWeight: "bold" },
            },
            {
              type: "text",
              left: 8,
              top: 60,
              style: { text: "Unresolved (!)", fill: "#888", fontSize: 12 },
            },
            {
              type: "text",
              left: 8,
              top: 76,
              style: {
                text: "{{last.unresolved}}",
                fill: "#f5a623",
                fontSize: 26,
                fontWeight: "bold",
              },
            },
            {
              type: "text",
              left: 8,
              top: 116,
              style: { text: "First / last", fill: "#888", fontSize: 12 },
            },
            {
              type: "text",
              left: 8,
              top: 132,
              style: {
                text: "{{last.first}}\n{{last.last}}",
                fill: "#eee",
                fontSize: 14,
                lineHeight: 18,
              },
            },
          ],
        },
      },
    },
  },
  {
    key: "netWorth",
    grid: { x: 3, y: 0, w: 9, h: 4 },
    definition: {
      title: "Net worth",
      query: { sql: balances },
      view: {
        echarts: {
          tooltip: { trigger: "axis", valueFormatter: "$fmt:money" },
          legend: { top: 0 },
          grid: { left: 60, right: 16, top: 32, bottom: 24 },
          xAxis: { type: "category" },
          yAxis: axisMoney,
          series: [
            {
              type: "line",
              name: "Net worth",
              encode: { x: "date", y: "net_worth" },
              lineStyle: { width: 3 },
              color: "#4caf50",
            },
            {
              type: "line",
              name: "Invested",
              encode: { x: "date", y: "invested" },
              areaStyle: { opacity: 0.2 },
              color: "#2196f3",
            },
            { type: "line", name: "Owed", encode: { x: "date", y: "owed" }, color: "#e53935" },
          ],
        },
      },
    },
  },
  {
    key: "bigNetWorth",
    grid: { x: 0, y: 4, w: 4, h: 2 },
    definition: bigNumber("Net worth", "net_worth", "#4caf50"),
  },
  {
    key: "bigInvested",
    grid: { x: 4, y: 4, w: 4, h: 2 },
    definition: bigNumber("Invested", "invested", "#2196f3"),
  },
  {
    key: "savingsRate",
    grid: { x: 8, y: 4, w: 4, h: 2 },
    definition: {
      title: "Savings rate",
      window: { last: "12M" },
      query: {
        sql: `${flows}
          SELECT strftime(start, '%Y-%m-%d') AS date,
                 CASE WHEN earned = 0 THEN NULL ELSE round((earned - spent) / earned, 4) END AS rate,
                 CASE WHEN sum(earned) OVER () = 0 THEN NULL
                      ELSE round(sum(earned - spent) OVER () / sum(earned) OVER (), 4) END AS window_rate
          FROM per ORDER BY start`,
      },
      view: {
        echarts: {
          grid: { left: 0, right: 0, top: "55%", bottom: 0 },
          xAxis: { type: "category", show: false, boundaryGap: false },
          yAxis: { type: "value", show: false },
          graphic: [
            {
              type: "text",
              left: 8,
              top: 4,
              style: {
                text: "{{last.window_rate|percent}}",
                fontSize: 28,
                fontWeight: "bold",
                fill: "#eee",
              },
            },
          ],
          series: [
            {
              type: "line",
              encode: { x: "date", y: "rate" },
              symbol: "none",
              lineStyle: { color: "#ab47bc" },
              areaStyle: { color: "#ab47bc", opacity: 0.25 },
            },
          ],
        },
      },
    },
  },
  {
    key: "cashflow",
    grid: { x: 0, y: 6, w: 12, h: 4 },
    definition: {
      title: "Cash flow",
      query: {
        sql: `${flows}
          SELECT strftime(start, '%Y-%m-%d') AS period,
                 round(spent, 0) AS spent,
                 round(invested, 0) AS invested,
                 round(earned - spent - invested, 0) AS unspent,
                 CASE WHEN earned = 0 THEN NULL ELSE round(spent / earned, 3) END AS expense_rate
          FROM per ORDER BY start`,
      },
      view: {
        echarts: {
          tooltip: { trigger: "axis" },
          legend: { top: 0 },
          grid: { left: 60, right: 50, top: 32, bottom: 24 },
          xAxis: { type: "category" },
          yAxis: [
            axisMoney,
            {
              type: "value",
              min: 0,
              max: 1,
              axisLabel: { formatter: "$fmt:percent" },
              splitLine: { show: false },
            },
          ],
          series: [
            {
              type: "bar",
              stack: "flow",
              name: "Spent",
              encode: { x: "period", y: "spent" },
              color: "#ef5350",
            },
            {
              type: "bar",
              stack: "flow",
              name: "Invested",
              encode: { x: "period", y: "invested" },
              color: "#2196f3",
            },
            {
              type: "bar",
              stack: "flow",
              name: "Unspent",
              encode: { x: "period", y: "unspent" },
              color: "#66bb6a",
            },
            {
              type: "line",
              name: "Expense rate",
              yAxisIndex: 1,
              encode: { x: "period", y: "expense_rate" },
              color: "#ffca28",
            },
          ],
        },
      },
    },
  },
  {
    key: "spending",
    grid: { x: 0, y: 10, w: 6, h: 5 },
    definition: {
      title: "Spending",
      query: {
        params: { prefix: "Expenses" },
        sql: `WITH lvl AS (SELECT len(string_split($prefix, ':')) + 1 AS d),
          v AS (
            SELECT * FROM valued_postings($currency)
            WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to
              AND (account = $prefix OR starts_with(account, $prefix || ':'))
          )
          SELECT array_to_string(string_split(account, ':')[1:(SELECT d FROM lvl)], ':') AS account,
                 coalesce(string_split(account, ':')[(SELECT d FROM lvl)], '(direct)') AS leaf,
                 round(sum(value), 0) AS amount,
                 bool_or(len(string_split(account, ':')) > (SELECT d FROM lvl)) AS has_children
          FROM v GROUP BY 1, 2 ORDER BY amount DESC`,
      },
      interactions: { drilldown: { param: "prefix", from: "account", when: "has_children" } },
      view: {
        echarts: {
          tooltip: { trigger: "item", valueFormatter: "$fmt:money" },
          series: [
            {
              type: "pie",
              radius: ["35%", "70%"],
              encode: { itemName: "account", value: "amount" },
              label: { formatter: "{@leaf}\n{d}%" },
            },
          ],
        },
      },
    },
  },
  {
    key: "rates",
    grid: { x: 6, y: 10, w: 6, h: 5 },
    definition: {
      title: "Exchange rates",
      windowChoices: ["inherit", "1W", "1M", "1Y", "ytd", "5Y"],
      query: {
        // Several commodities are indexed to 100 at the window start so their
        // changes compare; set `commodity` to one symbol to see its actual rate.
        params: { commodity: "" },
        sql: `WITH r AS (
            SELECT date, commodity, rate FROM rate
            WHERE currency = $currency AND commodity <> $currency AND date BETWEEN $from AND $to
              AND ($commodity = '' OR commodity = $commodity)
          ),
          base AS (SELECT commodity, arg_min(rate, date) AS r0 FROM r GROUP BY commodity)
          SELECT strftime(date, '%Y-%m-%d') AS date, commodity,
                 CASE WHEN $commodity = '' THEN round(100 * rate / r0, 3) ELSE rate END AS value
          FROM r JOIN base USING (commodity) ORDER BY date`,
      },
      view: {
        seriesFor: {
          column: "commodity",
          template: { type: "line", showSymbol: false, encode: { x: "date", y: "value" } },
        },
        echarts: {
          tooltip: { trigger: "axis" },
          legend: { top: 0 },
          grid: { left: 50, right: 16, top: 32, bottom: 56 },
          xAxis: { type: "time" },
          yAxis: { type: "value", scale: true },
          dataZoom: [{ type: "inside" }, { type: "slider", height: 18, bottom: 8 }],
        },
      },
    },
  },
];
```

- [ ] **Step 2: Write the use cases**

`server/src/app/settings.ts`:

```ts
import { ValidationError } from "../domain/errors.ts";
import type { Deps } from "../ports/deps.ts";
import type { Settings } from "../ports/state.ts";

export const getSettings = (deps: Pick<Deps, "state">): Promise<Settings> =>
  deps.state.getSettings();

/** UC3: only a commodity of kind `currency` can be the main currency. */
export async function setMainCurrency(
  deps: Pick<Deps, "state" | "cache">,
  input: { currency: string; version: number },
): Promise<Settings> {
  const commodity = (await deps.cache.commodities()).find((c) => c.symbol === input.currency);
  if (commodity?.kind !== "currency") {
    throw new ValidationError(`${input.currency} is not a currency in the journal`, [
      { path: "currency", message: "pick a commodity tagged kind: currency" },
    ]);
  }
  return deps.state.saveSettings({ mainCurrency: input.currency }, input.version);
}
```

`server/src/app/widgets.ts`:

```ts
import { ValidationError } from "../domain/errors.ts";
import {
  type Interval,
  resolveWindow,
  type WindowChoice,
  windowFromChoice,
} from "../domain/period.ts";
import {
  type Grid,
  type Widget,
  type WidgetDefinition,
  type WidgetDefinitionInput,
  WidgetDefinitionSchema,
  type WidgetOrigin,
} from "../domain/widget.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import { PRESETS } from "../presets/widgets.ts";

export interface WidgetDataRequest {
  from: string;
  to: string;
  interval: Interval;
  window?: WindowChoice | undefined;
  params?: Record<string, string | number> | undefined;
}

function parseDefinition(input: WidgetDefinitionInput): WidgetDefinition {
  const parsed = WidgetDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      "The widget definition is invalid",
      parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return parsed.data;
}

/** Values for a dry run of the SQL: today's month and the main currency. */
async function sampleParams(deps: Pick<Deps, "state" | "clock">, definition: WidgetDefinition) {
  const today = deps.clock.today();
  return {
    from: `${today.slice(0, 7)}-01`,
    to: today,
    interval: "month",
    currency: (await deps.state.getSettings()).mainCurrency,
    ...definition.query.params,
  };
}

async function checked(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  input: WidgetDefinitionInput,
) {
  const definition = parseDefinition(input);
  await deps.cache.validate(definition.query.sql, await sampleParams(deps, definition));
  return definition;
}

export const listWidgets = (deps: Pick<Deps, "state">) => deps.state.listWidgets();

export async function createWidget(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  input: { definition: WidgetDefinitionInput; grid: Grid; origin?: WidgetOrigin | undefined },
): Promise<Widget> {
  const definition = await checked(deps, input.definition);
  return deps.state.insertWidget({ definition, grid: input.grid, origin: input.origin ?? "user" });
}

export async function updateWidget(
  deps: Pick<Deps, "state" | "clock" | "cache">,
  id: string,
  input: { definition: WidgetDefinitionInput; grid: Grid; version: number },
): Promise<Widget> {
  await deps.state.getWidget(id);
  const definition = await checked(deps, input.definition);
  return deps.state.updateWidget(id, { definition, grid: input.grid }, input.version);
}

export const deleteWidget = (deps: Pick<Deps, "state">, id: string, version: number) =>
  deps.state.deleteWidget(id, version);

export async function seedPresets(deps: Pick<Deps, "state" | "clock" | "cache">): Promise<number> {
  if ((await deps.state.listWidgets()).length > 0) return 0;
  for (const preset of PRESETS) {
    await deps.state.insertWidget({
      definition: parseDefinition(preset.definition),
      grid: preset.grid,
      origin: "preset",
    });
  }
  return PRESETS.length;
}

/** UC1/UC2: binds the dashboard's parameters, the widget's window and its own parameters. */
export async function runWidgetQuery(
  deps: Pick<Deps, "state" | "cache">,
  id: string,
  request: WidgetDataRequest,
) {
  const widget = await deps.state.getWidget(id);
  const declared = widget.definition.query.params ?? {};
  for (const name of Object.keys(request.params ?? {})) {
    if (!(name in declared)) {
      throw new ValidationError(`Widget "${widget.definition.title}" has no parameter $${name}`);
    }
  }
  const window = request.window ? windowFromChoice(request.window) : widget.definition.window;
  const range = resolveWindow({ from: request.from, to: request.to }, window);
  const params = {
    ...declared,
    ...request.params,
    from: range.from,
    to: range.to,
    interval: request.interval,
    currency: (await deps.state.getSettings()).mainCurrency,
  };
  const started = performance.now();
  const result = await deps.cache.query(widget.definition.query.sql, params);
  log.info({
    event: "widget.query",
    widget: id,
    rows: result.rows.length,
    ms: Math.round(performance.now() - started),
  });
  return { ...result, params, revision: await deps.cache.revision() };
}
```

`server/test/support/deps.ts`:

```ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createDuckDbCache } from "../../src/adapters/duckdb/cache.ts";
import { createFsRepo } from "../../src/adapters/fs/repo.ts";
import { createHledgerLedger } from "../../src/adapters/hledger/ledger.ts";
import { createMemoryEvents } from "../../src/adapters/memory/events.ts";
import { createMemoryState } from "../../src/adapters/memory/state.ts";
import { createStubPrices } from "../../src/adapters/stub/prices.ts";
import { ingest } from "../../src/app/ingest.ts";
import { seedPresets } from "../../src/app/widgets.ts";
import { parseAccountsConfig } from "../../src/domain/roles.ts";
import type { Deps } from "../../src/ports/deps.ts";
import { fixedClock } from "./clock.ts";

export async function createTestDeps(): Promise<Deps> {
  const accounts = parseAccountsConfig(
    JSON.parse(readFileSync(new URL("../../config/accounts.json", import.meta.url), "utf8")),
  );
  const clock = fixedClock("2026-01-15");
  const deps: Deps = {
    accounts,
    clock,
    ledger: createHledgerLedger(),
    cache: await createDuckDbCache(),
    state: createMemoryState({ clock, defaultCurrency: accounts.defaultCurrency }),
    repo: await createFsRepo({
      source: fileURLToPath(new URL("../../fixtures/journal/", import.meta.url)),
      main: "main.journal",
    }),
    prices: createStubPrices({ "USD/UAH": "41.50", "EUR/UAH": "45.10" }),
    events: createMemoryEvents(),
    sync: { trigger: () => ({ running: false }) },
  };
  await ingest(deps);
  await seedPresets(deps);
  return deps;
}
```

- [ ] **Step 3: Write the tests**

`server/test/presets.test.ts`:

```ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, test } from "node:test";
import { runWidgetQuery } from "../src/app/widgets.ts";
import type { Deps } from "../src/ports/deps.ts";
import { PRESETS } from "../src/presets/widgets.ts";
import { createTestDeps } from "./support/deps.ts";

let deps: Deps;
const ids = new Map<string, string>();
before(async () => {
  deps = await createTestDeps();
  const widgets = await deps.state.listWidgets();
  PRESETS.forEach((p, i) => ids.set(p.key, widgets[i]?.id ?? ""));
});
const year2025 = { from: "2025-01-01", to: "2025-12-31", interval: "month" as const };

test("AC1: every preset returns rows on the fixture journal", async () => {
  for (const preset of PRESETS) {
    const { rows } = await runWidgetQuery(deps, ids.get(preset.key) ?? "", year2025);
    assert.ok(rows.length > 0, preset.key);
  }
});

test("net worth and invested at year end match hledger -X", async () => {
  const { rows } = await runWidgetQuery(deps, ids.get("netWorth") ?? "", year2025);
  const last = rows.at(-1) as { date: string; net_worth: number; invested: number; owed: number };
  assert.equal(last.date, "2025-12-31");
  const total = (query: string) => {
    const out = execFileSync(
      "hledger",
      [
        "-f",
        deps.repo.mainFile(),
        "bal",
        query,
        "-H",
        "--value=end,UAH",
        "-e",
        "2026-01-01",
        "-O",
        "csv",
        "--layout=bare",
      ],
      { encoding: "utf8" },
    );
    const lastLine = out.trim().split("\n").at(-1) ?? "";
    return Number(lastLine.split(",").at(-1)?.replaceAll('"', ""));
  };
  assert.ok(Math.abs(last.net_worth - total("^(Assets|Liabilities)(:|$)")) < 0.01);
  assert.ok(Math.abs(last.invested - total("^Assets:Invest(:|$)")) < 0.01);
  assert.ok(last.owed >= 0);
});

test("savings rate and expense rate add up to 1 in every period", async () => {
  const cash = await runWidgetQuery(deps, ids.get("cashflow") ?? "", year2025);
  const savings = await runWidgetQuery(deps, ids.get("savingsRate") ?? "", {
    ...year2025,
    window: "inherit",
  });
  cash.rows.forEach((row, i) => {
    const sum = Number(row.expense_rate) + Number(savings.rows[i]?.rate);
    assert.ok(Math.abs(sum - 1) < 0.002, `${row.period}: ${sum}`);
  });
});

test("a range without transactions gives null ratios, not errors", async () => {
  const empty = { from: "2030-01-01", to: "2030-03-31", interval: "month" as const };
  const stats = await runWidgetQuery(deps, ids.get("stats") ?? "", empty);
  assert.deepEqual(stats.rows, [{ txns: 0, unresolved: 0, first: null, last: null }]);
  const cash = await runWidgetQuery(deps, ids.get("cashflow") ?? "", empty);
  assert.equal(cash.rows[0]?.expense_rate, null);
});

test("drill-down narrows the spending breakdown", async () => {
  const top = await runWidgetQuery(deps, ids.get("spending") ?? "", year2025);
  assert.ok(top.rows.some((r) => r.account === "Expenses:Food" && r.has_children === true));
  const food = await runWidgetQuery(deps, ids.get("spending") ?? "", {
    ...year2025,
    params: { prefix: "Expenses:Food" },
  });
  assert.deepEqual(food.rows.map((r) => r.leaf).sort(), ["Groceries", "Restaurants"]);
});
```

Note on the parity query: `-H -e 2026-01-01` gives the balance on 2025-12-31; the `--value=end,UAH` valuation uses that day's rate, as the preset does. If the CSV layout differs in this hledger version, print it once and adjust the parsing, not the assertion.

`server/test/widgets-app.test.ts`:

```ts
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { setMainCurrency } from "../src/app/settings.ts";
import { createWidget, runWidgetQuery, updateWidget } from "../src/app/widgets.ts";
import { ConflictError, QueryFailedError, ValidationError } from "../src/domain/errors.ts";
import type { Deps } from "../src/ports/deps.ts";
import { createTestDeps } from "./support/deps.ts";

let deps: Deps;
before(async () => {
  deps = await createTestDeps();
});
const grid = { x: 0, y: 20, w: 6, h: 3 };
const view = { echarts: { series: [{ type: "bar" }] } };

test("a new widget's SQL is dry-run before it is stored", async () => {
  await assert.rejects(
    createWidget(deps, {
      definition: { title: "Bad", query: { sql: "SELECT nope FROM txn" }, view },
      grid,
    }),
    QueryFailedError,
  );
  await assert.rejects(
    createWidget(deps, { definition: { title: "", query: { sql: "SELECT 1" }, view }, grid }),
    ValidationError,
  );
  const ok = await createWidget(deps, {
    definition: {
      title: "Count",
      query: { sql: "SELECT count(*) AS n FROM txn WHERE date <= $to" },
      view,
    },
    grid,
  });
  assert.equal(ok.origin, "user");
});

test("a stale version is a conflict", async () => {
  const w = await createWidget(deps, {
    definition: { title: "A", query: { sql: "SELECT 1 AS x" }, view },
    grid,
  });
  await updateWidget(deps, w.id, { definition: { ...w.definition, title: "B" }, grid, version: 1 });
  await assert.rejects(
    updateWidget(deps, w.id, { definition: w.definition, grid, version: 1 }),
    ConflictError,
  );
});

test("the window choice overrides the widget's window; reserved and unknown params are rejected", async () => {
  const w = await createWidget(deps, {
    definition: {
      title: "Range",
      query: { sql: "SELECT $from AS f, $to AS t", params: { x: 1 } },
      view,
    },
    grid,
  });
  const base = { from: "2025-01-01", to: "2025-12-31", interval: "month" as const };
  assert.deepEqual((await runWidgetQuery(deps, w.id, { ...base, window: "1M" })).rows, [
    { f: "2025-12-01", t: "2025-12-31" },
  ]);
  await assert.rejects(
    runWidgetQuery(deps, w.id, { ...base, params: { from: "1900-01-01" } }),
    ValidationError,
  );
  await assert.rejects(runWidgetQuery(deps, w.id, { ...base, params: { y: 1 } }), ValidationError);
});

test("UC3: only a currency can be the main currency", async () => {
  const settings = await deps.state.getSettings();
  await assert.rejects(
    setMainCurrency(deps, { currency: "VOO", version: settings.version }),
    ValidationError,
  );
  const next = await setMainCurrency(deps, { currency: "USD", version: settings.version });
  assert.equal(next.mainCurrency, "USD");
});
```

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @hledger-dashboard/server test`
Expected: PASS. The `$from AS f` test relies on the window 1M with `to` 2025-12-31 giving `2025-12-01`.

- [ ] **Step 5: Commit**

```bash
git add server/src/presets server/src/app server/test
git commit -m "feat(task2): preset widgets, widget and settings use cases" -m "Agent: jcode <version> (<model>)"
```

---

### Task 10: Journal, sync and price use cases; sync runner and price timer

**Files:**

- Create: `server/src/app/journal.ts`, `server/src/app/sync.ts`, `server/src/app/prices.ts`, `server/src/jobs/sync-runner.ts`, `server/src/jobs/price-timer.ts`
- Modify: `server/test/support/deps.ts` (real sync runner)
- Test: `server/test/journal-app.test.ts`, `server/test/sync-runner.test.ts`, `server/test/prices-app.test.ts`

**Interfaces:**

- Consumes: Tasks 6–9.
- Produces:
  - `listJournalFiles(deps): Promise<{ revision: string; files: string[] }>` (paths relative to the working copy, from `hledger files`).
  - `readJournalFile(deps, path): Promise<{ path: string; content: string; revision: string }>`.
  - `saveJournalFile(deps, { path, content, baseRevision }): Promise<{ revision: string }>` (UC5: check, write, ingest, publish `revision`; log `journal.save.done`).
  - `syncOnce(deps): Promise<{ outcome: "ok" | "skipped"; revision: string }>` (UC6, stage A: fetch is a no-op).
  - `refreshPrices(deps): Promise<{ added: number; revision: string }>` (UC7).
  - `createSyncRunner(options: { run: () => Promise<{ outcome: "ok" | "skipped"; revision: string }>; record: (run: SyncRun) => Promise<void>; clock: Clock }): SyncTrigger & { idle(): Promise<void> }`.
  - `startPriceTimer(options: { refresh: () => Promise<unknown>; intervalMs: number }): () => void`.

- [ ] **Step 1: Write the failing tests**

`server/test/journal-app.test.ts`:

```ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { listJournalFiles, readJournalFile, saveJournalFile } from "../src/app/journal.ts";
import { ConflictError, NotFoundError, ValidationError } from "../src/domain/errors.ts";
import type { DashboardEvent } from "../src/ports/events.ts";
import type { Deps } from "../src/ports/deps.ts";
import { createTestDeps } from "./support/deps.ts";

let deps: Deps;
beforeEach(async () => {
  deps = await createTestDeps();
});

test("files are listed relative to the working copy", async () => {
  const { files } = await listJournalFiles(deps);
  assert.deepEqual([...files].sort(), [
    "2024.journal",
    "2025.journal",
    "commodities.journal",
    "main.journal",
    "prices.journal",
  ]);
});

test("UC5: a valid save writes, re-ingests and publishes the new revision", async () => {
  const events: DashboardEvent[] = [];
  deps.events.subscribe((e) => events.push(e));
  const file = await readJournalFile(deps, "2025.journal");
  const content = `${file.content}2025-12-31 * Late coffee\n    Expenses:Food:Restaurants  100 UAH\n    Assets:Cash\n`;
  const { revision } = await saveJournalFile(deps, {
    path: "2025.journal",
    content,
    baseRevision: file.revision,
  });
  assert.notEqual(revision, file.revision);
  assert.equal(await deps.cache.revision(), revision);
  const { rows } = await deps.cache.query(
    "SELECT count(*) AS n FROM txn WHERE description = 'Late coffee'",
    {},
  );
  assert.deepEqual(rows, [{ n: 1 }]);
  assert.deepEqual(
    events.map((e) => [e.type, e.revision]),
    [["revision", revision]],
  );
});

test("an hledger error is a 422-type validation error with file and line; nothing changes", async () => {
  const file = await readJournalFile(deps, "2025.journal");
  await assert.rejects(
    saveJournalFile(deps, {
      path: "2025.journal",
      content: "2025-01-01 Unbalanced\n    Assets:Cash  1 UAH\n    Assets:Cash  2 UAH\n",
      baseRevision: file.revision,
    }),
    (error: unknown) => error instanceof ValidationError && error.details?.file === "2025.journal",
  );
  assert.equal((await readJournalFile(deps, "2025.journal")).content, file.content);
});

test("a stale base revision is a conflict", async () => {
  await assert.rejects(
    saveJournalFile(deps, { path: "2025.journal", content: "", baseRevision: "stale" }),
    ConflictError,
  );
});

test("unknown and escaping paths are not found", async () => {
  for (const path of ["nope.journal", "../package.json", "/etc/hosts"]) {
    await assert.rejects(readJournalFile(deps, path), NotFoundError, path);
    await assert.rejects(
      saveJournalFile(deps, { path, content: "", baseRevision: "x" }),
      NotFoundError,
      path,
    );
  }
});
```

`server/test/sync-runner.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSyncRunner } from "../src/jobs/sync-runner.ts";
import { runProcess } from "../src/platform/context.ts";
import type { SyncRun } from "../src/ports/state.ts";
import { fixedClock } from "./support/clock.ts";

function deferred() {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

test("three triggers during a run cause exactly one more run, which records them as causes", async () => {
  const gate = deferred();
  let runs = 0;
  const recorded: SyncRun[] = [];
  const runner = createSyncRunner({
    clock: fixedClock("2026-01-15"),
    record: async (run) => {
      recorded.push(run);
    },
    run: async () => {
      runs++;
      if (runs === 1) await gate.promise;
      return { outcome: "ok", revision: `r${runs}` };
    },
  });
  assert.equal(runner.trigger("manual").running, false);
  const ids = ["a", "b", "c"].map((_, i) => `01a24e71-611d-7e1f-ac94-16382${i}fb42b1`);
  for (const id of ids)
    await runProcess("http", async () => runner.trigger("webhook"), { processId: id });
  gate.resolve();
  await runner.idle();
  assert.equal(runs, 2);
  assert.equal(recorded.length, 2);
  assert.deepEqual(recorded[1]?.causedBy, ids);
  assert.equal(recorded[1]?.trigger, "webhook");
});

test("a failing run is recorded and the runner keeps working", async () => {
  const recorded: SyncRun[] = [];
  let fail = true;
  const runner = createSyncRunner({
    clock: fixedClock("2026-01-15"),
    record: async (run) => {
      recorded.push(run);
    },
    run: async () => {
      if (fail) {
        fail = false;
        throw new Error("remote unreachable");
      }
      return { outcome: "skipped", revision: "r" };
    },
  });
  runner.trigger("poll");
  await runner.idle();
  runner.trigger("poll");
  await runner.idle();
  assert.deepEqual(
    recorded.map((r) => [r.outcome, r.errorCode]),
    [
      ["failed", "internal"],
      ["skipped", null],
    ],
  );
});
```

`server/test/prices-app.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { refreshPrices } from "../src/app/prices.ts";
import { createTestDeps } from "./support/deps.ts";

test("UC7: stub prices become pending prices and new rates; a repeat adds nothing", async () => {
  const deps = await createTestDeps();
  const events: string[] = [];
  deps.events.subscribe((e) => events.push(e.type));
  const first = await refreshPrices(deps);
  assert.equal(first.added, 2);
  const { rows } = await deps.cache.query(
    "SELECT rate FROM rate WHERE commodity = 'USD' AND currency = 'UAH' AND date = $d",
    { d: "2026-01-15" },
  );
  assert.deepEqual(rows, [{ rate: 41.5 }]);
  assert.equal((await refreshPrices(deps)).added, 0);
  assert.deepEqual(events, ["rates", "rates"]);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @hledger-dashboard/server exec node --test test/journal-app.test.ts test/sync-runner.test.ts test/prices-app.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

`server/src/app/journal.ts`:

```ts
import { relative } from "node:path";
import { NotFoundError } from "../domain/errors.ts";
import { currentProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import { ingest } from "./ingest.ts";

type JournalDeps = Pick<
  Deps,
  "ledger" | "repo" | "cache" | "state" | "clock" | "accounts" | "events"
>;

async function knownFiles(deps: Pick<Deps, "ledger" | "repo">): Promise<string[]> {
  const main = deps.repo.mainFile();
  const root = main.slice(0, main.lastIndexOf("/"));
  return (await deps.ledger.files(main)).map((file) => relative(root, file));
}

/** Only files hledger reads are editable; anything else is "not found". */
async function assertKnown(deps: Pick<Deps, "ledger" | "repo">, path: string): Promise<void> {
  if (!(await knownFiles(deps)).includes(path)) throw new NotFoundError(`No journal file ${path}`);
}

export async function listJournalFiles(deps: Pick<Deps, "ledger" | "repo">) {
  return { revision: await deps.repo.head(), files: await knownFiles(deps) };
}

export async function readJournalFile(deps: Pick<Deps, "ledger" | "repo">, path: string) {
  await assertKnown(deps, path);
  return { path, content: await deps.repo.readFile(path), revision: await deps.repo.head() };
}

/** UC5: check on a copy, write, re-ingest, notify. Stage B adds commit and push. */
export async function saveJournalFile(
  deps: JournalDeps,
  edit: { path: string; content: string; baseRevision: string },
): Promise<{ revision: string }> {
  await assertKnown(deps, edit.path);
  const revision = await deps.repo.commitEdit(edit, (mainFile) => deps.ledger.check(mainFile));
  log.info({ event: "journal.save.done", path: edit.path, revision });
  await ingest(deps);
  deps.events.publish({ type: "revision", revision, processId: currentProcess()?.processId ?? "" });
  return { revision };
}
```

`relative` from `node:path` is a pure function, not IO, and `node:` built-ins are not adapters, so `app/` may use it.

`server/src/app/sync.ts`:

```ts
import { currentProcess } from "../platform/context.ts";
import type { Deps } from "../ports/deps.ts";
import { ingest } from "./ingest.ts";

/** UC6 (ADR 0014): bring the cache up to the remote head. Stage A has no remote. */
export async function syncOnce(
  deps: Pick<Deps, "ledger" | "repo" | "cache" | "state" | "clock" | "accounts" | "events">,
): Promise<{ outcome: "ok" | "skipped"; revision: string }> {
  await deps.repo.fetch();
  const { revision, skipped } = await ingest(deps);
  if (!skipped)
    deps.events.publish({
      type: "revision",
      revision,
      processId: currentProcess()?.processId ?? "",
    });
  return { outcome: skipped ? "skipped" : "ok", revision };
}
```

`server/src/app/prices.ts`:

```ts
import { log } from "../platform/log.ts";
import { currentProcess } from "../platform/context.ts";
import type { Deps } from "../ports/deps.ts";
import { ingest } from "./ingest.ts";

/** UC7: fetch today's prices for every currency against the main one, then rebuild rates. */
export async function refreshPrices(
  deps: Pick<
    Deps,
    "ledger" | "repo" | "cache" | "state" | "clock" | "accounts" | "events" | "prices"
  >,
): Promise<{ added: number; revision: string }> {
  const main = (await deps.state.getSettings()).mainCurrency;
  const pairs = (await deps.cache.commodities())
    .filter((c) => c.kind === "currency" && c.symbol !== main)
    .map((c) => ({ base: c.symbol, quote: main }));
  const fetched = await deps.prices.fetch({ pairs, date: deps.clock.today() });
  const added = await deps.state.addPendingPrices(fetched);
  log.info({ event: "prices.fetched", pairs: pairs.length, fetched: fetched.length, added });
  const { revision } = await ingest(deps, { force: added > 0 });
  deps.events.publish({ type: "rates", revision, processId: currentProcess()?.processId ?? "" });
  return { added, revision };
}
```

`server/src/jobs/sync-runner.ts`:

```ts
// Single-flight sync (ADR 0014): a trigger only marks that a sync is needed.
// While a run is in progress, any number of triggers cause exactly one more run,
// which logs and records their process ids as causedBy.
import { AppError } from "../domain/errors.ts";
import { currentProcess, newProcessId, runProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { Clock } from "../ports/clock.ts";
import type { SyncTrigger } from "../ports/jobs.ts";
import type { SyncRun, SyncTriggerKind } from "../ports/state.ts";

export function createSyncRunner(options: {
  run: () => Promise<{ outcome: "ok" | "skipped"; revision: string }>;
  record: (run: SyncRun) => Promise<void>;
  clock: Clock;
}): SyncTrigger & { idle(): Promise<void> } {
  let active: Promise<void> | null = null;
  let pending: { kind: SyncTriggerKind; causedBy: string[] } | null = null;

  async function once(kind: SyncTriggerKind, causedBy: string[]): Promise<void> {
    const processId = newProcessId();
    await runProcess(
      "sync",
      async () => {
        const startedAt = options.clock.now().toISOString();
        let result: {
          outcome: SyncRun["outcome"];
          revision: string | null;
          errorCode: string | null;
        };
        try {
          const done = await options.run();
          result = { outcome: done.outcome, revision: done.revision, errorCode: null };
          log.info({
            event: "sync.done",
            trigger: kind,
            outcome: done.outcome,
            revision: done.revision,
          });
        } catch (error) {
          const errorCode = error instanceof AppError ? error.code : "internal";
          result = { outcome: "failed", revision: null, errorCode };
          log.error({ event: "sync.failed", trigger: kind, errorCode, err: error });
        }
        await options.record({
          processId,
          trigger: kind,
          causedBy,
          startedAt,
          finishedAt: options.clock.now().toISOString(),
          ...result,
        });
      },
      { processId, causedBy },
    );
  }

  async function loop(kind: SyncTriggerKind, causedBy: string[]): Promise<void> {
    await once(kind, causedBy);
    while (pending) {
      const next = pending;
      pending = null;
      await once(next.kind, next.causedBy);
    }
    active = null;
  }

  return {
    trigger(kind) {
      const cause = currentProcess()?.processId ?? newProcessId();
      if (active) {
        pending = { kind, causedBy: [...(pending?.causedBy ?? []), cause] };
        log.info({ event: "sync.coalesced", trigger: kind });
        return { running: true };
      }
      active = loop(kind, [cause]);
      return { running: false };
    },
    idle: async () => {
      while (active) await active;
    },
  };
}
```

`server/src/jobs/price-timer.ts`:

```ts
import { runProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";

/** Daily price fetch (ADR 0008). Each tick is its own business process. */
export function startPriceTimer(options: {
  refresh: () => Promise<unknown>;
  intervalMs: number;
}): () => void {
  const timer = setInterval(() => {
    void runProcess("prices", async () => {
      try {
        await options.refresh();
      } catch (error) {
        log.error({ event: "prices.failed", err: error });
      }
    });
  }, options.intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
```

In `server/test/support/deps.ts`, replace `sync: { trigger: () => ({ running: false }) }` with a runner built after `deps` exists:

```ts
import { syncOnce } from "../../src/app/sync.ts";
import { createSyncRunner } from "../../src/jobs/sync-runner.ts";
// …inside createTestDeps(), after `const deps: Deps = { … sync: { trigger: () => ({ running: false }) } }`:
deps.sync = createSyncRunner({
  clock,
  run: () => syncOnce(deps),
  record: (run) => deps.state.recordSyncRun(run),
});
```

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @hledger-dashboard/server test`
Expected: PASS, including architecture (the only new `try` blocks are in `jobs/`).

- [ ] **Step 5: Commit**

```bash
git add server/src/app server/src/jobs server/test
git commit -m "feat(task2): journal save, single-flight sync and price refresh" -m "Agent: jcode <version> (<model>)"
```

---

### Task 11: HTTP routes, SSE, composition root

**Files:**

- Create: `server/src/http/routes/{dashboard,widgets,settings,journal,sync,prices,events}.ts`
- Modify: `server/src/app.ts` (`createApp(deps)`), `server/src/main.ts` (composition root), `server/package.json` (`dev` script, `pino-pretty`)
- Modify: `server/test/smoke.test.ts` (uses `createTestDeps()`)
- Test: `server/test/http.test.ts`

**Interfaces:**

- Consumes: all use cases; `Deps`.
- Produces: routes under `/api` (all JSON; errors are problem+json):

| Method | Path                       | Body / query                                 | Response                                                |
| ------ | -------------------------- | -------------------------------------------- | ------------------------------------------------------- |
| GET    | `/health`                  |                                              | `{ ok: true, hledger }`                                 |
| GET    | `/dashboard`               |                                              | `{ settings, widgets, revision, currencies: string[] }` |
| POST   | `/widgets`                 | `{ definition, grid }`                       | `201 Widget`                                            |
| PUT    | `/widgets/:id`             | `{ definition, grid, version }`              | `Widget`                                                |
| DELETE | `/widgets/:id`             | `?version=N`                                 | `204`                                                   |
| POST   | `/widgets/:id/data`        | `{ from, to, interval, window?, params? }`   | `{ columns, rows, params, revision }`                   |
| PUT    | `/settings/main-currency`  | `{ currency, version }`                      | `Settings`                                              |
| GET    | `/journal/files`           |                                              | `{ revision, files }`                                   |
| GET    | `/journal/files/:path{.+}` |                                              | `{ path, content, revision }`                           |
| PUT    | `/journal/files/:path{.+}` | header `If-Match: <revision>`, `{ content }` | `{ revision }`                                          |
| POST   | `/sync`                    |                                              | `202 { running }`                                       |
| GET    | `/sync/runs`               |                                              | `SyncRun[]`                                             |
| POST   | `/prices/refresh`          |                                              | `{ added, revision }`                                   |
| GET    | `/events`                  |                                              | SSE: `event: revision                                   | rates | sync`, `data: DashboardEvent` |

- `createApp(deps: Deps)`, `AppType`.

- [ ] **Step 1: Write the failing test**

`server/test/http.test.ts`:

```ts
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createApp } from "../src/app.ts";
import type { Deps } from "../src/ports/deps.ts";
import { createTestDeps } from "./support/deps.ts";
import { captureLogs } from "./support/logs.ts";

let deps: Deps;
let app: ReturnType<typeof createApp>;
before(async () => {
  deps = await createTestDeps();
  app = createApp(deps);
});
const json = (body: unknown, headers: Record<string, string> = {}) => ({
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

test("UC1: dashboard lists presets and a widget returns rows", async () => {
  const dash = await (await app.request("/api/dashboard")).json();
  assert.equal(dash.widgets.length, 8);
  assert.deepEqual(dash.currencies, ["EUR", "UAH", "USD"]);
  const id = dash.widgets[0].id;
  const res = await app.request(`/api/widgets/${id}/data`, {
    method: "POST",
    ...json({ from: "2025-01-01", to: "2025-12-31", interval: "month" }),
  });
  assert.equal(res.status, 200);
  assert.ok((await res.json()).rows.length > 0);
});

test("UC1: a bad request body is a 400", async () => {
  const dash = await (await app.request("/api/dashboard")).json();
  const res = await app.request(`/api/widgets/${dash.widgets[0].id}/data`, {
    method: "POST",
    ...json({ from: "yesterday", to: "2025-12-31", interval: "fortnight" }),
  });
  assert.equal(res.status, 400);
  assert.deepEqual((await res.json()).errors.map((e: { path: string }) => e.path).sort(), [
    "from",
    "interval",
  ]);
});

test("UC2: drill-down parameter is passed through", async () => {
  const dash = await (await app.request("/api/dashboard")).json();
  const spending = dash.widgets.find(
    (w: { definition: { title: string } }) => w.definition.title === "Spending",
  );
  const res = await app.request(`/api/widgets/${spending.id}/data`, {
    method: "POST",
    ...json({
      from: "2025-01-01",
      to: "2025-12-31",
      interval: "month",
      params: { prefix: "Expenses:Food" },
    }),
  });
  assert.equal((await res.json()).rows.length, 2);
});

test("UC3: switching to an asset is 422, to a currency is 200, a stale version is 409", async () => {
  const { settings } = await (await app.request("/api/dashboard")).json();
  const put = (body: unknown) =>
    app.request("/api/settings/main-currency", { method: "PUT", ...json(body) });
  assert.equal((await put({ currency: "VOO", version: settings.version })).status, 422);
  assert.equal((await put({ currency: "EUR", version: settings.version })).status, 200);
  assert.equal((await put({ currency: "UAH", version: settings.version })).status, 409);
  assert.equal((await put({ currency: "UAH", version: settings.version + 1 })).status, 200);
});

test("UC4: create, update, stale update, delete", async () => {
  const definition = {
    title: "Count",
    query: { sql: "SELECT count(*) AS n FROM txn" },
    view: { echarts: {} },
  };
  const grid = { x: 0, y: 30, w: 4, h: 2 };
  const created = await app.request("/api/widgets", {
    method: "POST",
    ...json({ definition, grid }),
  });
  assert.equal(created.status, 201);
  const w = await created.json();
  const bad = await app.request("/api/widgets", {
    method: "POST",
    ...json({ definition: { ...definition, query: { sql: "DROP TABLE txn" } }, grid }),
  });
  assert.equal(bad.status, 422);
  assert.equal((await bad.json()).code, "query_failed");
  const updated = await app.request(`/api/widgets/${w.id}`, {
    method: "PUT",
    ...json({ definition, grid: { ...grid, x: 4 }, version: 1 }),
  });
  assert.equal(updated.status, 200);
  assert.equal(
    (
      await app.request(`/api/widgets/${w.id}`, {
        method: "PUT",
        ...json({ definition, grid, version: 1 }),
      })
    ).status,
    409,
  );
  assert.equal(
    (await app.request(`/api/widgets/${w.id}?version=2`, { method: "DELETE" })).status,
    204,
  );
  assert.equal(
    (
      await app.request(`/api/widgets/${w.id}/data`, {
        method: "POST",
        ...json({ from: "2025-01-01", to: "2025-12-31", interval: "month" }),
      })
    ).status,
    404,
  );
});

test("UC5 + AC4: a save is one traced process from request to ingest", async () => {
  const processId = "01a24e71-611d-7e1f-ac94-163827fb42b1";
  const file = await (await app.request("/api/journal/files/2025.journal")).json();
  const logs = captureLogs();
  let res: Response;
  try {
    res = await app.request("/api/journal/files/2025.journal", {
      method: "PUT",
      ...json(
        {
          content: `${file.content}\n2025-12-31 * Tea\n    Expenses:Food:Restaurants  50 UAH\n    Assets:Cash\n`,
        },
        { "If-Match": file.revision, "X-Process-Id": processId },
      ),
    });
  } finally {
    logs.restore();
  }
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-process-id"), processId);
  const events = logs.lines.map((l) => l.event);
  assert.ok(
    events.includes("journal.save.done") &&
      events.includes("ingest.done") &&
      events.includes("http.request"),
    String(events),
  );
  assert.deepEqual(
    logs.lines.filter((l) => l.processId !== processId),
    [],
  );
});

test("UC5: stale If-Match is 409, a missing If-Match is 400, a broken journal is 422, traversal is 404", async () => {
  const file = await (await app.request("/api/journal/files/2024.journal")).json();
  const put = (path: string, headers: Record<string, string>, content = file.content) =>
    app.request(`/api/journal/files/${path}`, { method: "PUT", ...json({ content }, headers) });
  assert.equal((await put("2024.journal", { "If-Match": "stale" })).status, 409);
  assert.equal((await put("2024.journal", {})).status, 400);
  const broken = await put(
    "2024.journal",
    { "If-Match": file.revision },
    "2024-01-01 x\n    A  1 UAH\n    B  2 UAH\n",
  );
  assert.equal(broken.status, 422);
  assert.equal((await broken.json()).details.file, "2024.journal");
  assert.equal((await put("..%2Fpackage.json", { "If-Match": file.revision })).status, 404);
  assert.equal((await app.request("/api/journal/files/..%2Fpackage.json")).status, 404);
});

test("UC6: sync is accepted and recorded", async () => {
  const res = await app.request("/api/sync", { method: "POST" });
  assert.equal(res.status, 202);
  await (deps.sync as unknown as { idle(): Promise<void> }).idle();
  const runs = await (await app.request("/api/sync/runs")).json();
  assert.equal(runs[0].outcome, "skipped");
});

test("UC7: price refresh adds pending prices and notifies SSE subscribers", async () => {
  const stream = await app.request("/api/events");
  const reader = stream.body?.getReader();
  const refreshed = await app.request("/api/prices/refresh", { method: "POST" });
  assert.equal(refreshed.status, 200);
  const chunk = new TextDecoder().decode((await reader?.read())?.value);
  assert.match(chunk, /event: rates/);
  await reader?.cancel();
});
```

Update `server/test/smoke.test.ts`:

```ts
// Smoke test run by the pre-push hook: the API boots on the test journal and
// can reach hledger, which every feature of the backend depends on.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { createTestDeps } from "./support/deps.ts";

test("GET /api/health reports the hledger version", async () => {
  const res = await createApp(await createTestDeps()).request("/api/health");
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.ok, true);
  assert.match(body.hledger, /^\d+\.\d+/);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @hledger-dashboard/server exec node --test test/http.test.ts`
Expected: FAIL (`createApp` takes no deps, routes missing).

- [ ] **Step 3: Implement the routes**

`server/src/http/routes/widgets.ts`:

```ts
import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import { createWidget, deleteWidget, runWidgetQuery, updateWidget } from "../../app/widgets.ts";
import { INTERVALS, isIsoDate } from "../../domain/period.ts";
import { GridSchema, WindowChoiceSchema } from "../../domain/widget.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";
import { onInvalid } from "../validate.ts";

const IsoDate = z.string().refine(isIsoDate, "use YYYY-MM-DD");
// The definition is validated by the use case, which reports content errors as 422.
const Body = z.object({ definition: z.record(z.string(), z.unknown()), grid: GridSchema });
const DataBody = z.object({
  from: IsoDate,
  to: IsoDate,
  interval: z.enum(INTERVALS),
  window: WindowChoiceSchema.optional(),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

export function widgetRoutes(deps: Deps) {
  return new Hono<HttpEnv>()
    .post("/", sValidator("json", Body, onInvalid), async (c) => {
      const { definition, grid } = c.req.valid("json");
      return c.json(await createWidget(deps, { definition: definition as never, grid }), 201);
    })
    .put(
      "/:id",
      sValidator("json", Body.extend({ version: z.int().min(1) }), onInvalid),
      async (c) => {
        const { definition, grid, version } = c.req.valid("json");
        return c.json(
          await updateWidget(deps, c.req.param("id"), {
            definition: definition as never,
            grid,
            version,
          }),
        );
      },
    )
    .delete(
      "/:id",
      sValidator("query", z.object({ version: z.coerce.number().int().min(1) }), onInvalid),
      async (c) => {
        await deleteWidget(deps, c.req.param("id"), c.req.valid("query").version);
        return c.body(null, 204);
      },
    )
    .post("/:id/data", sValidator("json", DataBody, onInvalid), async (c) =>
      c.json(await runWidgetQuery(deps, c.req.param("id"), c.req.valid("json"))),
    );
}
```

`definition as never` hands the loosely typed record to the use case, whose own `WidgetDefinitionSchema.safeParse` is the real check (it reports 422 with field errors). Do not tighten `Body` to the full schema: that would turn content errors into 400s.

`server/src/http/routes/dashboard.ts`:

```ts
import { Hono } from "hono";
import { getSettings } from "../../app/settings.ts";
import { listWidgets } from "../../app/widgets.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";

export function dashboardRoutes(deps: Deps) {
  return new Hono<HttpEnv>().get("/", async (c) =>
    c.json({
      settings: await getSettings(deps),
      widgets: await listWidgets(deps),
      revision: await deps.cache.revision(),
      currencies: (await deps.cache.commodities())
        .filter((x) => x.kind === "currency")
        .map((x) => x.symbol),
    }),
  );
}
```

`server/src/http/routes/settings.ts`:

```ts
import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import { setMainCurrency } from "../../app/settings.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";
import { onInvalid } from "../validate.ts";

export function settingsRoutes(deps: Deps) {
  return new Hono<HttpEnv>().put(
    "/main-currency",
    sValidator(
      "json",
      z.object({ currency: z.string().min(1), version: z.int().min(1) }),
      onInvalid,
    ),
    async (c) => c.json(await setMainCurrency(deps, c.req.valid("json"))),
  );
}
```

`server/src/http/routes/journal.ts`:

```ts
import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import { listJournalFiles, readJournalFile, saveJournalFile } from "../../app/journal.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";
import { onInvalid } from "../validate.ts";

export function journalRoutes(deps: Deps) {
  return new Hono<HttpEnv>()
    .get("/files", async (c) => c.json(await listJournalFiles(deps)))
    .get("/files/:path{.+}", async (c) => {
      const file = await readJournalFile(deps, decodeURIComponent(c.req.param("path")));
      c.header("ETag", file.revision);
      return c.json(file);
    })
    .put(
      "/files/:path{.+}",
      sValidator("header", z.object({ "if-match": z.string().min(1) }), onInvalid),
      sValidator("json", z.object({ content: z.string().max(10_000_000) }), onInvalid),
      async (c) =>
        c.json(
          await saveJournalFile(deps, {
            path: decodeURIComponent(c.req.param("path")),
            content: c.req.valid("json").content,
            baseRevision: c.req.valid("header")["if-match"],
          }),
        ),
    );
}
```

`server/src/http/routes/sync.ts`:

```ts
import { Hono } from "hono";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";

export function syncRoutes(deps: Deps) {
  return new Hono<HttpEnv>()
    .post("/", (c) => c.json(deps.sync.trigger("manual"), 202))
    .get("/runs", async (c) => c.json(await deps.state.syncRuns(20)));
}
```

`server/src/http/routes/prices.ts`:

```ts
import { Hono } from "hono";
import { refreshPrices } from "../../app/prices.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";

export function priceRoutes(deps: Deps) {
  return new Hono<HttpEnv>().post("/refresh", async (c) => c.json(await refreshPrices(deps)));
}
```

`server/src/http/routes/events.ts`:

```ts
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { Deps } from "../../ports/deps.ts";
import type { DashboardEvent } from "../../ports/events.ts";
import type { HttpEnv } from "../env.ts";

/** Live updates (spec UC5–UC7): at most once; clients refetch on reconnect. */
export function eventRoutes(deps: Deps) {
  return new Hono<HttpEnv>().get("/", (c) =>
    streamSSE(c, async (stream) => {
      const queue: DashboardEvent[] = [];
      let wake: () => void = () => {};
      const unsubscribe = deps.events.subscribe((event) => {
        queue.push(event);
        wake();
      });
      stream.onAbort(unsubscribe);
      while (!stream.aborted) {
        const event = queue.shift();
        if (event) {
          await stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
          continue;
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
          setTimeout(resolve, 15_000); // keep-alive tick
        });
        if (queue.length === 0) await stream.writeSSE({ event: "ping", data: "" });
      }
      unsubscribe();
    }),
  );
}
```

Replace `server/src/app.ts`:

```ts
import { createBaseApp } from "./http/base.ts";
import { dashboardRoutes } from "./http/routes/dashboard.ts";
import { eventRoutes } from "./http/routes/events.ts";
import { journalRoutes } from "./http/routes/journal.ts";
import { priceRoutes } from "./http/routes/prices.ts";
import { settingsRoutes } from "./http/routes/settings.ts";
import { syncRoutes } from "./http/routes/sync.ts";
import { widgetRoutes } from "./http/routes/widgets.ts";
import type { Deps } from "./ports/deps.ts";

export function createApp(deps: Deps) {
  return createBaseApp()
    .get("/health", async (c) =>
      c.json({ ok: true as const, hledger: await deps.ledger.version() }),
    )
    .route("/dashboard", dashboardRoutes(deps))
    .route("/widgets", widgetRoutes(deps))
    .route("/settings", settingsRoutes(deps))
    .route("/journal", journalRoutes(deps))
    .route("/sync", syncRoutes(deps))
    .route("/prices", priceRoutes(deps))
    .route("/events", eventRoutes(deps));
}

/** Route types, imported by the web client for a typed `hc` client. */
export type AppType = ReturnType<typeof createApp>;
```

Replace `server/src/main.ts`:

```ts
// Composition root (ADR 0010): the only place that knows which adapters run.
// Stage A: the test journal, in-memory DuckDB and state, stub prices, no remote.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createDuckDbCache } from "./adapters/duckdb/cache.ts";
import { createFsRepo } from "./adapters/fs/repo.ts";
import { createHledgerLedger } from "./adapters/hledger/ledger.ts";
import { createMemoryEvents } from "./adapters/memory/events.ts";
import { createMemoryState } from "./adapters/memory/state.ts";
import { createStubPrices } from "./adapters/stub/prices.ts";
import { systemClock } from "./adapters/system-clock.ts";
import { createApp } from "./app.ts";
import { ingest } from "./app/ingest.ts";
import { refreshPrices } from "./app/prices.ts";
import { syncOnce } from "./app/sync.ts";
import { seedPresets } from "./app/widgets.ts";
import { parseAccountsConfig } from "./domain/roles.ts";
import { startPriceTimer } from "./jobs/price-timer.ts";
import { createSyncRunner } from "./jobs/sync-runner.ts";
import { runProcess } from "./platform/context.ts";
import { log } from "./platform/log.ts";
import type { Deps } from "./ports/deps.ts";

process.on("unhandledRejection", (error) => {
  log.fatal({ event: "process.unhandled_rejection", err: error });
  process.exit(1);
});
process.on("uncaughtException", (error) => {
  log.fatal({ event: "process.uncaught_exception", err: error });
  process.exit(1);
});

const accounts = parseAccountsConfig(
  JSON.parse(readFileSync(new URL("../config/accounts.json", import.meta.url), "utf8")),
);
const clock = systemClock;
const deps: Deps = {
  accounts,
  clock,
  ledger: createHledgerLedger(),
  cache: await createDuckDbCache(),
  state: createMemoryState({ clock, defaultCurrency: accounts.defaultCurrency }),
  repo: await createFsRepo({
    source:
      process.env.JOURNAL_DIR ?? fileURLToPath(new URL("../fixtures/journal/", import.meta.url)),
    main: process.env.JOURNAL_MAIN ?? "main.journal",
  }),
  prices: createStubPrices({
    "USD/UAH": "41.50",
    "EUR/UAH": "45.10",
    "EUR/USD": "1.09",
    "UAH/USD": "0.024",
  }),
  events: createMemoryEvents(),
  sync: { trigger: () => ({ running: false }) },
};
deps.sync = createSyncRunner({
  clock,
  run: () => syncOnce(deps),
  record: (run) => deps.state.recordSyncRun(run),
});

await runProcess("startup", async () => {
  await ingest(deps);
  await seedPresets(deps);
});
startPriceTimer({ refresh: () => refreshPrices(deps), intervalMs: 24 * 60 * 60 * 1000 });

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: createApp(deps).fetch, port }, (info) => {
  log.info({ event: "server.listening", port: info.port });
});
```

Install the dev formatter and update the dev script:

Run: `pnpm --filter @hledger-dashboard/server add -D pino-pretty@^13.2.0`

In `server/package.json`: `"dev": "node --watch src/main.ts | pino-pretty"`.

- [ ] **Step 4: Run all tests and the server**

Run: `pnpm --filter @hledger-dashboard/server test`
Expected: PASS.

Run: `pnpm --filter @hledger-dashboard/server dev` and in another shell `curl -s -D - localhost:8787/api/dashboard | head -20`
Expected: `X-Process-Id` header, JSON with 8 widgets; the server log shows `ingest.done` under a `startup` process and `http.request` under the request's id. Stop the server.

- [ ] **Step 5: Commit**

```bash
git add server pnpm-lock.yaml
git commit -m "feat(task2): HTTP API for UC1–UC7, live events and the stage A composition root" -m "Agent: jcode <version> (<model>)"
```

---

### Task 12: Web: API client, process ids, widget runtime

**Files:**

- Create: `web/src/lib/process-id.ts`, `web/src/lib/api.ts`, `web/src/lib/widget/format.ts`, `web/src/lib/widget/build-option.ts`
- Test: `web/src/lib/process-id.test.ts`, `web/src/lib/widget/build-option.test.ts`
- Modify: `web/package.json` (`echarts`, `@types/node`, `test` script), `web/tsconfig.json` (`types` adds `node`)

**Interfaces:**

- Consumes: `AppType` (server `./app`), `WidgetDefinition` (server `./widget`).
- Produces:
  - `uuidv7(now?: number): string`.
  - `ApiError` (`problem: Problem`), `Problem` type (same fields as the server's), `startAction(): { processId: string; api: Client }` where `Client = ReturnType<typeof hc<AppType>>`, `unwrap<R extends { ok: boolean; json(): Promise<unknown> }>(request: Promise<R>): Promise<JsonOf<R>>`.
  - `formatters(currency: string): Record<"money" | "compact" | "percent", (value: unknown) => string>`.
  - `buildOption(definition: Pick<WidgetDefinition, "view">, context: { rows: Array<Record<string, unknown>>; params: Record<string, string | number>; currency: string }): Record<string, unknown>`.

- [ ] **Step 1: Dependencies and test script**

Run: `pnpm --filter @hledger-dashboard/web add echarts@^6.1.0 && pnpm --filter @hledger-dashboard/web add -D @types/node@^24.19.4`

In `web/package.json` set `"test": "node --test \"src/**/*.test.ts\""`. In `web/tsconfig.json` set `"types": ["svelte", "vite/client", "node"]`.

- [ ] **Step 2: Write the failing tests**

`web/src/lib/process-id.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { uuidv7 } from "./process-id.ts";

test("uuidv7 has version 7, the variant bits, and sorts by time", () => {
  const a = uuidv7(1_700_000_000_000);
  const b = uuidv7(1_700_000_000_001);
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.ok(a < b);
  assert.equal(a.slice(0, 8), "018bcfe5");
});
```

`web/src/lib/widget/build-option.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildOption } from "./build-option.ts";

const ctx = (rows: Array<Record<string, unknown>>) => ({
  rows,
  params: { from: "2025-01-01", to: "2025-12-31" },
  currency: "UAH",
});

test("rows become dataset 0", () => {
  const option = buildOption({ view: { echarts: { series: [{ type: "bar" }] } } }, ctx([{ x: 1 }]));
  assert.deepEqual(option.dataset, [{ source: [{ x: 1 }] }]);
});

test("templates read the last row, the first row and the params, with formats", () => {
  const option = buildOption(
    {
      view: {
        echarts: {
          graphic: [
            {
              style: {
                text: "{{last.v|money}} / {{first.v|percent}} / {{params.from}} / {{last.missing}}",
              },
            },
          ],
        },
      },
    },
    ctx([{ v: 0.25 }, { v: 1234567.4 }]),
  ) as { graphic: Array<{ style: { text: string } }> };
  assert.equal(option.graphic[0]?.style.text, "1,234,567 UAH / 25.0% / 2025-01-01 / —");
});

test("null values render as a dash", () => {
  const option = buildOption(
    { view: { echarts: { title: { text: "{{last.rate|percent}}" } } } },
    ctx([{ rate: null }]),
  );
  assert.deepEqual(option.title, { text: "—" });
  const empty = buildOption({ view: { echarts: { title: { text: "{{last.rate}}" } } } }, ctx([]));
  assert.deepEqual(empty.title, { text: "—" });
});

test("$fmt strings become formatter functions", () => {
  const option = buildOption(
    { view: { echarts: { tooltip: { valueFormatter: "$fmt:money" } } } },
    ctx([]),
  ) as {
    tooltip: { valueFormatter: (v: unknown) => string };
  };
  assert.equal(option.tooltip.valueFormatter(1500), "1,500 UAH");
  assert.throws(() => buildOption({ view: { echarts: { x: "$fmt:nope" } } }, ctx([])), /nope/);
});

test("seriesFor makes one filtered series per value", () => {
  const option = buildOption(
    {
      view: {
        echarts: {},
        seriesFor: { column: "c", template: { type: "line", encode: { x: "d", y: "v" } } },
      },
    },
    ctx([
      { c: "USD", d: "1", v: 1 },
      { c: "EUR", d: "1", v: 2 },
      { c: "USD", d: "2", v: 3 },
    ]),
  ) as { series: Array<{ name: string; datasetIndex: number }>; dataset: unknown[] };
  assert.deepEqual(
    option.series.map((s) => [s.name, s.datasetIndex]),
    [
      ["USD", 1],
      ["EUR", 2],
    ],
  );
  assert.equal(option.dataset.length, 3);
});

test("sankey rows become nodes and links", () => {
  const option = buildOption(
    {
      view: {
        echarts: { series: [{ type: "sankey", encode: { source: "s", target: "t", value: "v" } }] },
      },
    },
    ctx([
      { s: "Income:Salary", t: "Income", v: 10 },
      { s: "Income", t: "Expenses:Food", v: 4 },
    ]),
  ) as { series: Array<{ data: unknown; links: unknown; encode?: unknown }> };
  assert.deepEqual(option.series[0]?.data, [
    { name: "Income:Salary" },
    { name: "Income" },
    { name: "Expenses:Food" },
  ]);
  assert.deepEqual(option.series[0]?.links, [
    { source: "Income:Salary", target: "Income", value: 10 },
    { source: "Income", target: "Expenses:Food", value: 4 },
  ]);
  assert.equal(option.series[0]?.encode, undefined);
});

test("sunburst rows with account paths become a tree", () => {
  const option = buildOption(
    { view: { echarts: { series: [{ type: "sunburst", encode: { path: "a", value: "v" } }] } } },
    ctx([
      { a: "Expenses:Food:Groceries", v: 3 },
      { a: "Expenses:Food:Restaurants", v: 1 },
      { a: "Expenses:Rent", v: 5 },
    ]),
  ) as { series: Array<{ data: unknown }> };
  assert.deepEqual(option.series[0]?.data, [
    {
      name: "Expenses",
      children: [
        {
          name: "Food",
          children: [
            { name: "Groceries", value: 3 },
            { name: "Restaurants", value: 1 },
          ],
        },
        { name: "Rent", value: 5 },
      ],
    },
  ]);
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `pnpm --filter @hledger-dashboard/web test`
Expected: FAIL, modules not found.

- [ ] **Step 4: Implement**

`web/src/lib/process-id.ts`:

```ts
/** UUIDv7 (RFC 9562): 48-bit millisecond timestamp, version 7, random rest. */
export function uuidv7(now: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let ts = BigInt(now);
  for (let i = 5; i >= 0; i--) {
    bytes[i] = Number(ts & 0xffn);
    ts >>= 8n;
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
```

`web/src/lib/api.ts`:

```ts
import type { AppType } from "@hledger-dashboard/server/app";
import { hc } from "hono/client";
import { uuidv7 } from "./process-id.ts";

export interface Problem {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  processId: string;
  errors?: Array<{ path: string; message: string }>;
  details?: Record<string, unknown>;
}

export class ApiError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem) {
    super(problem.detail);
    this.problem = problem;
  }
}

export type Client = ReturnType<typeof hc<AppType>>;

/**
 * One business process per user action (ADR 0011): every request made for the
 * action carries the same X-Process-Id, which error toasts show for log lookup.
 */
export function startAction(): { processId: string; api: Client } {
  const processId = uuidv7();
  return { processId, api: hc<AppType>("/", { headers: { "X-Process-Id": processId } }) };
}

type JsonOf<R> = R extends { json(): Promise<infer J> } ? J : never;

export async function unwrap<R extends { ok: boolean; status: number; json(): Promise<unknown> }>(
  request: Promise<R>,
): Promise<JsonOf<R>> {
  const res = await request;
  if (res.ok) return (res.status === 204 ? undefined : await res.json()) as JsonOf<R>;
  const body = (await res.json().catch(() => null)) as Problem | null;
  throw new ApiError(
    body ?? {
      type: "about:blank",
      title: "Error",
      status: res.status,
      code: "internal",
      detail: `HTTP ${res.status}`,
      processId: "",
    },
  );
}
```

`web/src/lib/widget/format.ts`:

```ts
export type FormatName = "money" | "compact" | "percent";

const isMissing = (v: unknown) =>
  v === null || v === undefined || v === "" || Number.isNaN(Number(v));

export function formatters(currency: string): Record<FormatName, (value: unknown) => string> {
  return {
    money: (v) =>
      isMissing(v) ? "—" : `${Math.round(Number(v)).toLocaleString("en-US")} ${currency}`,
    compact: (v) =>
      isMissing(v)
        ? "—"
        : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(
            Number(v),
          ),
    percent: (v) => (isMissing(v) ? "—" : `${(Number(v) * 100).toFixed(1)}%`),
  };
}
```

`web/src/lib/widget/build-option.ts`:

```ts
// Turns a widget definition plus query rows into an ECharts option (ADR 0013).
// Adds the four things plain ECharts JSON cannot express: named formatters,
// value templates, seriesFor, and data shapes for series that ignore `dataset`.
import type { WidgetDefinition } from "@hledger-dashboard/server/widget";
import { type FormatName, formatters } from "./format.ts";

type Row = Record<string, unknown>;
type Json = Record<string, unknown>;
export interface RenderContext {
  rows: Row[];
  params: Record<string, string | number>;
  currency: string;
}

const TEMPLATE = /\{\{(last|first|params)\.([A-Za-z0-9_]+)(?:\|(money|compact|percent))?\}\}/g;

function walk(value: unknown, fn: (leaf: unknown) => unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => walk(v, fn));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, fn)]));
  }
  return fn(value);
}

function linksAndNodes(series: Json, rows: Row[]): void {
  const {
    source = "source",
    target = "target",
    value = "value",
  } = series.encode as Record<string, string>;
  series.links = rows.map((r) => ({ source: r[source], target: r[target], value: r[value] }));
  series.data = [...new Set(rows.flatMap((r) => [r[source], r[target]]))].map((name) => ({ name }));
  delete series.encode;
}

function tree(series: Json, rows: Row[]): void {
  const { path = "path", value = "value" } = series.encode as Record<string, string>;
  type Node = { name: string; value?: unknown; children?: Node[] };
  const root: Node[] = [];
  for (const row of rows) {
    let level = root;
    const parts = String(row[path] ?? "").split(":");
    parts.forEach((name, i) => {
      let node = level.find((n) => n.name === name);
      if (!node) {
        node = { name };
        level.push(node);
      }
      if (i === parts.length - 1) node.value = row[value];
      else level = node.children ??= [];
    });
  }
  series.data = root;
  delete series.encode;
}

export function buildOption(
  definition: Pick<WidgetDefinition, "view">,
  context: RenderContext,
): Json {
  const format = formatters(context.currency);
  const option = structuredClone(definition.view.echarts) as Json;
  const datasets: Json[] = [{ source: context.rows }];

  const seriesFor = definition.view.seriesFor;
  if (seriesFor) {
    const values = [...new Set(context.rows.map((r) => r[seriesFor.column]))];
    option.series = values.map((value, i) => {
      datasets.push({
        transform: { type: "filter", config: { dimension: seriesFor.column, "=": value } },
      });
      return { ...structuredClone(seriesFor.template), name: String(value), datasetIndex: i + 1 };
    });
  }
  option.dataset = datasets;

  for (const series of [option.series ?? []].flat() as Json[]) {
    if ((series.type === "sankey" || series.type === "graph") && series.encode)
      linksAndNodes(series, context.rows);
    if ((series.type === "sunburst" || series.type === "treemap") && series.encode)
      tree(series, context.rows);
  }

  const last = context.rows.at(-1) ?? {};
  const first = context.rows[0] ?? {};
  const filled = walk(option, (leaf) => {
    if (typeof leaf !== "string") return leaf;
    if (leaf.startsWith("$fmt:")) {
      const name = leaf.slice(5) as FormatName;
      const fn = format[name];
      if (!fn)
        throw new Error(`Unknown formatter ${leaf}; use $fmt:money, $fmt:compact or $fmt:percent`);
      return fn;
    }
    if (!leaf.includes("{{")) return leaf;
    return leaf.replace(TEMPLATE, (_, scope: string, key: string, fmt?: FormatName) => {
      const source: Record<string, unknown> =
        scope === "last" ? last : scope === "first" ? first : context.params;
      const value = source[key];
      if (fmt) return format[fmt](value);
      return value === null || value === undefined ? "—" : String(value);
    });
  }) as Json;
  filled.backgroundColor = "transparent";
  return filled;
}
```

- [ ] **Step 5: Run tests and typecheck**

Run: `pnpm --filter @hledger-dashboard/web test && pnpm --filter @hledger-dashboard/web typecheck`
Expected: PASS; svelte-check 0 errors.

- [ ] **Step 6: Commit**

```bash
git add web pnpm-lock.yaml
git commit -m "feat(task2): web API client with process ids, and the widget runtime" -m "Agent: jcode <version> (<model>)"
```

---

### Task 13: Web: dashboard (UC1–UC4)

**Files:**

- Create: `web/src/components/Dashboard.svelte`, `web/src/components/Controls.svelte`, `web/src/components/Tile.svelte`, `web/src/components/WidgetEditor.svelte`, `web/src/components/Toast.svelte`, `web/src/lib/toast.svelte.ts`
- Modify: `web/src/App.svelte`

**Interfaces:**

- Consumes: `startAction`, `unwrap`, `ApiError` (Task 12), `buildOption`, API routes (Task 11), `Widget`, `WidgetDefinitionSchema` (server `./widget`).
- Produces: `toast` store `{ show(message: string, processId?: string): void; items }`; components:
  - `Controls` props `{ range, interval, currency, currencies, onchange }`.
  - `Tile` props `{ widget: Widget; range: { from: string; to: string }; interval: Interval; currency: string; tick: number; onedit: (w: Widget) => void }`.
  - `WidgetEditor` props `{ widget: Widget | null; onclose: (changed: boolean) => void }`.

- [ ] **Step 1: Toasts**

`web/src/lib/toast.svelte.ts`:

```ts
import { ApiError } from "./api.ts";

export interface ToastItem {
  id: number;
  message: string;
  processId: string;
}

let next = 0;
export const toasts = $state<ToastItem[]>([]);

/** Shows an error with its processId, so the matching log lines can be found. */
export function showError(error: unknown): void {
  const item: ToastItem =
    error instanceof ApiError
      ? { id: next++, message: error.problem.detail, processId: error.problem.processId }
      : {
          id: next++,
          message: error instanceof Error ? error.message : String(error),
          processId: "",
        };
  toasts.push(item);
  setTimeout(() => {
    const index = toasts.findIndex((t) => t.id === item.id);
    if (index >= 0) toasts.splice(index, 1);
  }, 8000);
}
```

`web/src/components/Toast.svelte`:

```svelte
<script lang="ts">
  import { toasts } from "../lib/toast.svelte.ts";
</script>

<div class="toasts">
  {#each toasts as toast (toast.id)}
    <div class="toast">
      {toast.message}
      {#if toast.processId}
        <small>process {toast.processId}</small>
      {/if}
    </div>
  {/each}
</div>

<style>
  .toasts { position: fixed; right: 12px; bottom: 12px; display: grid; gap: 8px; z-index: 10; }
  .toast { background: #5c1f1f; color: #fff; padding: 8px 12px; border-radius: 6px; max-width: 420px; }
  small { display: block; opacity: 0.7; font-family: monospace; }
</style>
```

- [ ] **Step 2: Tile**

`web/src/components/Tile.svelte`:

```svelte
<script lang="ts">
  import type { Widget } from "@hledger-dashboard/server/widget";
  import { ApiError, startAction, unwrap } from "../lib/api.ts";
  import { buildOption } from "../lib/widget/build-option.ts";

  type Interval = "day" | "week" | "month" | "quarter" | "year";
  let {
    widget,
    range,
    interval,
    currency,
    tick,
    onedit,
  }: {
    widget: Widget;
    range: { from: string; to: string };
    interval: Interval;
    currency: string;
    tick: number;
    onedit: (w: Widget) => void;
  } = $props();

  let el: HTMLDivElement;
  let chart: { setOption(o: unknown, notMerge: boolean): void; resize(): void; dispose(): void; on(e: string, f: (p: { data?: unknown }) => void): void } | null = null;
  let error = $state<string | null>(null);
  let drill = $state<string[]>([]);
  let windowChoice = $state(widget.definition.windowChoices?.[0] ?? "inherit");
  let rows = $state<Array<Record<string, unknown>>>([]);

  const drilldown = $derived(widget.definition.interactions?.drilldown);
  const params = $derived(
    drilldown && drill.length > 0 ? { [drilldown.param]: drill[drill.length - 1] ?? "" } : undefined,
  );

  async function load() {
    const { api } = startAction();
    error = null;
    try {
      const result = await unwrap(
        api.api.widgets[":id"].data.$post({
          param: { id: widget.id },
          json: {
            ...range,
            interval,
            ...(widget.definition.windowChoices ? { window: windowChoice } : {}),
            ...(params ? { params } : {}),
          },
        }),
      );
      rows = result.rows as Array<Record<string, unknown>>;
      await draw(result.params as Record<string, string | number>);
    } catch (e) {
      error = e instanceof ApiError ? `${e.problem.detail} (process ${e.problem.processId})` : String(e);
    }
  }

  async function draw(bound: Record<string, string | number>) {
    if (!chart) {
      const echarts = await import("echarts");
      chart = echarts.init(el, "dark", { renderer: "canvas" });
      chart.on("click", (p) => {
        const row = p.data as Record<string, unknown> | undefined;
        if (!drilldown || !row) return;
        if (drilldown.when && !row[drilldown.when]) return;
        drill = [...drill, String(row[drilldown.from])];
      });
      new ResizeObserver(() => chart?.resize()).observe(el);
    }
    chart.setOption(buildOption(widget.definition, { rows, params: bound, currency }), true);
  }

  $effect(() => {
    void [range.from, range.to, interval, currency, tick, windowChoice, drill.length, widget.version];
    load();
  });
  $effect(() => () => chart?.dispose());
</script>

<div class="tile">
  <header>
    <h3>
      {widget.definition.title}{#each drill as step}
        <span> › {step.split(":").at(-1)}</span>
      {/each}
    </h3>
    {#if drill.length > 0}
      <button onclick={() => (drill = drill.slice(0, -1))}>← back</button>
    {/if}
    {#if widget.definition.windowChoices}
      <select bind:value={windowChoice}>
        {#each widget.definition.windowChoices as choice}
          <option value={choice}>{choice}</option>
        {/each}
      </select>
    {/if}
    <button class="edit" onclick={() => onedit(widget)} title="Edit">✎</button>
  </header>
  {#if error}
    <p class="error">{error}</p>
  {/if}
  <div class="chart" bind:this={el}></div>
</div>

<style>
  .tile { background: #1b1b1b; border-radius: 8px; padding: 6px; display: flex; flex-direction: column; height: 100%; box-sizing: border-box; }
  header { display: flex; gap: 6px; align-items: center; }
  h3 { margin: 0 4px; font-size: 13px; color: #aaa; font-weight: 500; flex: 1; }
  .chart { flex: 1; min-height: 0; }
  .error { color: #ff8a80; font-size: 12px; margin: 4px; }
  button, select { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; font-size: 12px; }
</style>
```

- [ ] **Step 3: Controls and editor**

`web/src/components/Controls.svelte`:

```svelte
<script lang="ts">
  type Interval = "day" | "week" | "month" | "quarter" | "year";
  let {
    range = $bindable(),
    interval = $bindable(),
    currency,
    currencies,
    oncurrency,
    onadd,
  }: {
    range: { from: string; to: string };
    interval: Interval;
    currency: string;
    currencies: string[];
    oncurrency: (c: string) => void;
    onadd: () => void;
  } = $props();
</script>

<div class="controls">
  <label>From <input type="date" bind:value={range.from}></label>
  <label>To <input type="date" bind:value={range.to}></label>
  <label>
    Interval
    <select bind:value={interval}>
      {#each ["day", "week", "month", "quarter", "year"] as i}
        <option value={i}>{i}</option>
      {/each}
    </select>
  </label>
  <label>
    Currency
    <select value={currency} onchange={(e) => oncurrency(e.currentTarget.value)}>
      {#each currencies as c}
        <option value={c}>{c}</option>
      {/each}
    </select>
  </label>
  <button onclick={onadd}>+ Widget</button>
</div>

<style>
  .controls { display: flex; gap: 12px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; }
  input, select, button { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; padding: 2px 6px; }
</style>
```

`web/src/components/WidgetEditor.svelte`:

```svelte
<script lang="ts">
  import type { Widget } from "@hledger-dashboard/server/widget";
  import { ApiError, startAction, unwrap } from "../lib/api.ts";

  let { widget, onclose }: { widget: Widget | null; onclose: (changed: boolean) => void } = $props();

  const blank = {
    title: "New widget",
    query: { sql: "SELECT count(*) AS txns FROM txn WHERE date BETWEEN $from AND $to" },
    view: { echarts: { graphic: [{ type: "text", left: 8, top: 8, style: { text: "{{last.txns}}", fontSize: 28, fill: "#eee" } }] } },
  };
  let definition = $state(JSON.stringify(widget?.definition ?? blank, null, 2));
  let grid = $state({ ...(widget?.grid ?? { x: 0, y: 40, w: 4, h: 3 }) });
  let problems = $state<string[]>([]);

  async function save() {
    problems = [];
    const { api } = startAction();
    try {
      const body = { definition: JSON.parse(definition), grid };
      if (widget) {
        await unwrap(api.api.widgets[":id"].$put({ param: { id: widget.id }, json: { ...body, version: widget.version } }));
      } else {
        await unwrap(api.api.widgets.$post({ json: body }));
      }
      onclose(true);
    } catch (e) {
      problems =
        e instanceof ApiError
          ? [e.problem.detail, ...(e.problem.errors ?? []).map((x) => `${x.path}: ${x.message}`), `process ${e.problem.processId}`]
          : [String(e)];
    }
  }

  async function remove() {
    if (!widget || !confirm(`Delete "${widget.definition.title}"?`)) return;
    const { api } = startAction();
    try {
      await unwrap(api.api.widgets[":id"].$delete({ param: { id: widget.id }, query: { version: String(widget.version) } }));
      onclose(true);
    } catch (e) {
      problems = [e instanceof ApiError ? e.problem.detail : String(e)];
    }
  }
</script>

<div class="backdrop">
  <div class="editor">
    <h2>{widget ? "Edit widget" : "New widget"}</h2>
    <textarea bind:value={definition} spellcheck="false"></textarea>
    <div class="grid">
      {#each ["x", "y", "w", "h"] as const as key}
        <label>{key} <input type="number" bind:value={grid[key]}></label>
      {/each}
    </div>
    {#each problems as p}
      <p class="problem">{p}</p>
    {/each}
    <div class="actions">
      <button onclick={save}>Save</button>
      {#if widget}
        <button onclick={remove}>Delete</button>
      {/if}
      <button onclick={() => onclose(false)}>Cancel</button>
    </div>
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; background: #000a; display: grid; place-items: center; z-index: 5; }
  .editor { background: #1e1e1e; padding: 16px; border-radius: 8px; width: min(900px, 95vw); }
  textarea { width: 100%; height: 50vh; font-family: monospace; font-size: 12px; background: #111; color: #ddd; }
  .grid { display: flex; gap: 12px; margin: 8px 0; }
  input { width: 60px; }
  .problem { color: #ff8a80; margin: 2px 0; font-size: 13px; }
  .actions { display: flex; gap: 8px; }
</style>
```

- [ ] **Step 4: Dashboard and App**

`web/src/components/Dashboard.svelte`:

```svelte
<script lang="ts">
  import type { Widget } from "@hledger-dashboard/server/widget";
  import { startAction, unwrap } from "../lib/api.ts";
  import { showError } from "../lib/toast.svelte.ts";
  import Controls from "./Controls.svelte";
  import Tile from "./Tile.svelte";
  import WidgetEditor from "./WidgetEditor.svelte";

  let range = $state({ from: "2025-01-01", to: "2025-12-31" });
  let interval = $state<"day" | "week" | "month" | "quarter" | "year">("month");
  let widgets = $state<Widget[]>([]);
  let settings = $state({ mainCurrency: "", version: 0 });
  let currencies = $state<string[]>([]);
  let tick = $state(0);
  let editing = $state<{ widget: Widget | null } | null>(null);

  async function load() {
    const { api } = startAction();
    try {
      const dash = await unwrap(api.api.dashboard.$get());
      widgets = dash.widgets as Widget[];
      settings = dash.settings;
      currencies = dash.currencies;
    } catch (e) {
      showError(e);
    }
  }

  async function setCurrency(currency: string) {
    const { api } = startAction();
    try {
      settings = await unwrap(api.api.settings["main-currency"].$put({ json: { currency, version: settings.version } }));
      tick++;
    } catch (e) {
      showError(e);
      await load();
    }
  }

  $effect(() => {
    load();
    const events = new EventSource("/api/events");
    const refresh = () => {
      tick++;
      load();
    };
    events.addEventListener("revision", refresh);
    events.addEventListener("rates", refresh);
    return () => events.close();
  });
</script>

<Controls
  bind:range
  bind:interval
  currency={settings.mainCurrency}
  {currencies}
  oncurrency={setCurrency}
  onadd={() => (editing = { widget: null })}
/>

<div class="grid">
  {#each widgets as widget (widget.id)}
    <div
      style="grid-column: {widget.grid.x + 1} / span {widget.grid.w}; grid-row: {widget.grid.y + 1} / span {widget.grid.h}"
    >
      <svelte:boundary>
        <Tile
          {widget}
          {range}
          {interval}
          currency={settings.mainCurrency}
          {tick}
          onedit={(w) => (editing = { widget: w })}
        />
        {#snippet failed(error, reset)}
          <div class="failed">
            <p>
              This widget failed to render: {error instanceof Error ? error.message : String(error)}
            </p>
            <button onclick={reset}>Retry</button>
          </div>
        {/snippet}
      </svelte:boundary>
    </div>
  {/each}
</div>

{#if editing}
  <WidgetEditor
    widget={editing.widget}
    onclose={(changed) => {
      editing = null;
      if (changed) load();
    }}
  />
{/if}

<style>
  .grid { display: grid; grid-template-columns: repeat(12, 1fr); grid-auto-rows: 70px; gap: 10px; }
  .failed { background: #2a1515; color: #ff8a80; padding: 8px; border-radius: 8px; height: 100%; box-sizing: border-box; }
</style>
```

Replace `web/src/App.svelte` (journal and sync tabs arrive in Task 14):

```svelte
<script lang="ts">
  import Dashboard from "./components/Dashboard.svelte";
  import Toast from "./components/Toast.svelte";
</script>

<main>
  <h1>hledger dashboard</h1>
  <Dashboard />
</main>
<Toast />

<style>
  :global(body) { background: #111; color: #ddd; font: 13px system-ui, sans-serif; margin: 12px; }
  h1 { font-size: 16px; margin: 0 0 10px; }
</style>
```

- [ ] **Step 5: Typecheck, build, check in a browser**

Run: `pnpm --filter @hledger-dashboard/web typecheck && pnpm --filter @hledger-dashboard/web build`
Expected: 0 errors; build succeeds (ECharts is a separate lazy chunk).

Run both dev servers (`pnpm --filter @hledger-dashboard/server dev`, `pnpm --filter @hledger-dashboard/web dev`), open `http://localhost:5173`, and check:

1. Eight tiles render (UC1); changing the date range re-queries them.
2. Clicking "Food" in the spending pie shows Groceries/Restaurants; "← back" returns (UC2).
3. Switching currency to USD changes the numbers (UC3); EUR works too.
4. "+ Widget" with the default definition adds a tile; editing its SQL to `SELECT nope` shows the 422 problem with a process id; deleting removes it (UC4).
5. Editing a preset's SQL to a query that fails at run time (e.g. `SELECT 1/0::INT AS x FROM txn WHERE $from > 'x'`) shows the error inside that tile only.

Take a screenshot for the defense if useful; do not commit it.

- [ ] **Step 6: Commit**

```bash
git add web
git commit -m "feat(task2): dashboard with drill-down, currency switch and widget editor" -m "Agent: jcode <version> (<model>)"
```

---

### Task 14: Web: journal editor and sync panel (UC5–UC7)

**Files:**

- Create: `web/src/components/JournalEditor.svelte`, `web/src/components/SyncPanel.svelte`
- Modify: `web/src/App.svelte` (tabs)

**Interfaces:**

- Consumes: API routes `/journal/*`, `/sync`, `/sync/runs`, `/prices/refresh` (Task 11); `startAction`, `unwrap`, `ApiError`, `showError`.

- [ ] **Step 1: Journal editor**

`web/src/components/JournalEditor.svelte`:

```svelte
<script lang="ts">
  import { ApiError, startAction, unwrap } from "../lib/api.ts";
  import { showError } from "../lib/toast.svelte.ts";

  let files = $state<string[]>([]);
  let path = $state("");
  let content = $state("");
  let revision = $state("");
  let message = $state<{ kind: "ok" | "error"; text: string } | null>(null);

  async function open(next: string) {
    const { api } = startAction();
    try {
      const file = await unwrap(api.api.journal.files[":path{.+}"].$get({ param: { "path{.+}": encodeURIComponent(next) } }));
      path = file.path;
      content = file.content;
      revision = file.revision;
      message = null;
    } catch (e) {
      showError(e);
    }
  }

  async function save() {
    const { api, processId } = startAction();
    try {
      const result = await unwrap(
        api.api.journal.files[":path{.+}"].$put(
          { param: { "path{.+}": encodeURIComponent(path) }, json: { content } },
          { headers: { "If-Match": revision } },
        ),
      );
      revision = result.revision;
      message = { kind: "ok", text: `Saved (process ${processId})` };
    } catch (e) {
      if (e instanceof ApiError && e.problem.status === 409) {
        message = { kind: "error", text: "The journal changed since you opened it. Reload the file and apply your edit again." };
      } else if (e instanceof ApiError) {
        const where = e.problem.details?.file ? ` at ${e.problem.details.file}:${e.problem.details.line}` : "";
        message = { kind: "error", text: `${e.problem.detail}${where} (process ${e.problem.processId})` };
      } else {
        showError(e);
      }
    }
  }

  $effect(() => {
    const { api } = startAction();
    unwrap(api.api.journal.files.$get())
      .then((list) => {
        files = list.files;
        if (list.files[0]) open(list.files.includes("2025.journal") ? "2025.journal" : list.files[0]);
      })
      .catch(showError);
  });
</script>

<div class="journal">
  <nav>
    {#each files as f}
      <button class:active={f === path} onclick={() => open(f)}>{f}</button>
    {/each}
  </nav>
  <section>
    <textarea bind:value={content} spellcheck="false"></textarea>
    <div class="bar">
      <button onclick={save} disabled={!path}>Save</button>
      <button onclick={() => open(path)} disabled={!path}>Reload</button>
      {#if message}
        <span class={message.kind}>{message.text}</span>
      {/if}
    </div>
  </section>
</div>

<style>
  .journal { display: grid; grid-template-columns: 180px 1fr; gap: 10px; }
  nav { display: grid; gap: 4px; align-content: start; }
  textarea { width: 100%; height: 70vh; font-family: monospace; font-size: 12px; background: #111; color: #ddd; }
  .bar { display: flex; gap: 8px; align-items: center; }
  .active { outline: 1px solid #4caf50; }
  .ok { color: #81c784; }
  .error { color: #ff8a80; }
  button { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; }
</style>
```

If svelte-check reports the param key name differently for `:path{.+}` in this Hono version, use the key it suggests; the route stays the same.

- [ ] **Step 2: Sync panel**

`web/src/components/SyncPanel.svelte`:

```svelte
<script lang="ts">
  import { startAction, unwrap } from "../lib/api.ts";
  import { showError } from "../lib/toast.svelte.ts";

  type Run = { processId: string; trigger: string; outcome: string; startedAt: string; revision: string | null; errorCode: string | null; causedBy: string[] };
  let runs = $state<Run[]>([]);
  let note = $state("");

  async function refreshRuns() {
    const { api } = startAction();
    runs = (await unwrap(api.api.sync.runs.$get()).catch((e) => {
      showError(e);
      return [];
    })) as Run[];
  }

  async function syncNow() {
    const { api, processId } = startAction();
    try {
      const result = await unwrap(api.api.sync.$post());
      note = result.running ? `Queued after the current run (process ${processId})` : `Started (process ${processId})`;
      setTimeout(refreshRuns, 1500);
    } catch (e) {
      showError(e);
    }
  }

  async function refreshPrices() {
    const { api, processId } = startAction();
    try {
      const result = await unwrap(api.api.prices.refresh.$post());
      note = `${result.added} new prices (process ${processId})`;
    } catch (e) {
      showError(e);
    }
  }

  $effect(() => {
    refreshRuns();
  });
</script>

<div class="actions">
  <button onclick={syncNow}>Sync now</button>
  <button onclick={refreshPrices}>Refresh prices</button>
  <span>{note}</span>
</div>
<table>
  <thead>
    <tr>
      <th>Started</th>
      <th>Trigger</th>
      <th>Outcome</th>
      <th>Revision</th>
      <th>Process</th>
      <th>Caused by</th>
    </tr>
  </thead>
  <tbody>
    {#each runs as run (run.processId)}
      <tr>
        <td>{run.startedAt}</td>
        <td>{run.trigger}</td>
        <td>{run.outcome}{run.errorCode ? ` (${run.errorCode})` : ""}</td>
        <td>{run.revision?.slice(0, 10) ?? "—"}</td>
        <td><code>{run.processId}</code></td>
        <td>{run.causedBy.length}</td>
      </tr>
    {/each}
  </tbody>
</table>

<style>
  .actions { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid #333; }
  button { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; }
</style>
```

- [ ] **Step 3: Tabs in App**

Replace `web/src/App.svelte`:

```svelte
<script lang="ts">
  import Dashboard from "./components/Dashboard.svelte";
  import JournalEditor from "./components/JournalEditor.svelte";
  import SyncPanel from "./components/SyncPanel.svelte";
  import Toast from "./components/Toast.svelte";

  const tabs = ["dashboard", "journal", "sync"] as const;
  let tab = $state<(typeof tabs)[number]>("dashboard");
  $effect(() => {
    const fromHash = () => {
      const hash = location.hash.slice(1);
      tab = (tabs as readonly string[]).includes(hash) ? (hash as (typeof tabs)[number]) : "dashboard";
    };
    fromHash();
    addEventListener("hashchange", fromHash);
    return () => removeEventListener("hashchange", fromHash);
  });
</script>

<main>
  <header>
    <h1>hledger dashboard</h1>
    {#each tabs as t}
      <a href={`#${t}`} class:active={tab === t}>{t}</a>
    {/each}
  </header>
  {#if tab === "dashboard"}
    <Dashboard />
  {:else if tab === "journal"}
    <JournalEditor />
  {:else}
    <SyncPanel />
  {/if}
</main>
<Toast />

<style>
  :global(body) { background: #111; color: #ddd; font: 13px system-ui, sans-serif; margin: 12px; }
  header { display: flex; gap: 14px; align-items: baseline; margin-bottom: 10px; }
  h1 { font-size: 16px; margin: 0; }
  a { color: #888; text-decoration: none; }
  a.active { color: #fff; border-bottom: 2px solid #4caf50; }
</style>
```

- [ ] **Step 4: Typecheck, build, check in a browser**

Run: `pnpm --filter @hledger-dashboard/web typecheck && pnpm --filter @hledger-dashboard/web build`
Expected: 0 errors.

With both dev servers running, check:

1. `#journal`: add a transaction to `2025.journal`, Save → "Saved (process …)"; the dashboard (other tab) refreshes via SSE and the stats tile count goes up (UC5).
2. Break a posting (two amounts that don't balance), Save → the hledger message with `2025.journal:<line>`; nothing changes on the dashboard.
3. Open the journal in two browser tabs, save in one, then save in the other → the conflict message (409).
4. `#sync`: "Sync now" → a run with outcome `skipped` appears (UC6). "Refresh prices" → "N new prices"; the rate explorer gains a point on today (UC7); a second click → "0 new prices".
5. In the server log, filter one action: `pnpm --filter @hledger-dashboard/server exec node src/main.ts | grep <processId>` shows its request, `journal.save.done` and `ingest.done` lines.

- [ ] **Step 5: Commit**

```bash
git add web
git commit -m "feat(task2): journal editor and sync panel" -m "Agent: jcode <version> (<model>)"
```

---

### Task 15: Docs and final verification

**Files:**

- Modify: `README.md` (Development: stage A runs on the test journal; `JOURNAL_DIR`, `JOURNAL_MAIN`, `LOG_LEVEL`, `HLEDGER_BIN`; following one process in the log)
- Modify: `standards/checks.md` (web tests row: `node --test` in `web/`, catches widget runtime regressions)
- Modify: `tasks/task2/domain.md` (the three deviations listed at the top of this plan)

- [ ] **Step 1: README development section**

Add after the `pnpm verify` block in `README.md`:

```markdown
Stage A (task 2) runs on the generated test journal in `server/fixtures/journal/`,
copied to a temporary directory at startup, so edits in the web editor never touch
the committed files. Environment variables:

| Variable       | Default                   | Meaning                                 |
| -------------- | ------------------------- | --------------------------------------- |
| `JOURNAL_DIR`  | `server/fixtures/journal` | Directory copied as the working journal |
| `JOURNAL_MAIN` | `main.journal`            | Main file inside it                     |
| `HLEDGER_BIN`  | `hledger`                 | hledger binary                          |
| `LOG_LEVEL`    | `info`                    | pino log level                          |

Every log line carries a `processId`. The web app sends one per user action and
shows it in error messages; `grep <processId>` in the server output shows that
action from request to ingest.
```

- [ ] **Step 2: Domain spec deviations**

In `tasks/task2/domain.md`, in the cache table, remove the `price` row and `precision` from `commodity`, and add after the cache table:

```markdown
Stage A has no `price` table: `hledger prices` has no JSON output, so widgets use
`rate`. It arrives with persisted pending prices in stage B. The rate explorer
shows the actual rate of one commodity when its `commodity` parameter is set in
the widget editor.
```

- [ ] **Step 3: Full verification**

Run: `pnpm verify`
Expected: biome, typecheck (server and web), tests (server and web), build: all pass.

Run: `rg -n 'try \{' server/src`
Expected: matches only under `server/src/adapters/` and `server/src/jobs/` (AC5).

- [ ] **Step 4: Commit**

```bash
git add README.md standards/checks.md tasks/task2/domain.md
git commit -m "docs(task2): stage A development notes and domain spec deviations" -m "Agent: jcode <version> (<model>)"
```

---

## Acceptance criteria → tasks

| AC       | Checked by                                                                           |
| -------- | ------------------------------------------------------------------------------------ |
| AC1      | Task 9 `presets.test.ts` ("every preset returns rows")                               |
| AC2      | Task 11 `http.test.ts` (UC1–UC7), Tasks 13–14 browser checks                         |
| AC3      | Task 3 `architecture.test.ts`                                                        |
| AC4      | Task 11 `http.test.ts` ("UC5 + AC4"), Task 1 `platform.test.ts`                      |
| AC5      | Task 2 `http-base.test.ts`, Task 3 try/catch rule, Task 15 `rg`                      |
| AC6, AC7 | Stage B plan (AC7 parity is already exercised in Task 9 against the in-memory cache) |
| AC8      | Done in the design commits                                                           |
| AC9      | Task 15 `pnpm verify`                                                                |
