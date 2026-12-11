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

// A field error from the check pipeline names its check; the editor shows it.
const FIELD_ERROR = { path: "x", message: "nope", check: "rows.query-failed" };

function app() {
  return createBaseApp()
    .get("/validation", () => {
      throw new ValidationError("bad content", [FIELD_ERROR], { file: "2025.journal", line: 3 });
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
    if (code === "validation") {
      assert.deepEqual(body.errors, [FIELD_ERROR]);
      assert.deepEqual(body.details, { file: "2025.journal", line: 3 });
    }
  });
}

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
  const ids: string[] = [];
  for (const headers of [
    {},
    {},
    { "X-Process-Id": "../../etc" },
    { "X-Process-Id": "../../etc" },
  ]) {
    const res = await app().request("/api/not-found", { headers });
    ids.push(res.headers.get("x-process-id") ?? "");
  }
  for (const id of ids) assert.equal(isProcessId(id), true, id);
  assert.equal(new Set(ids).size, ids.length);
});

test("unknown routes are 404 problems", async () => {
  const res = await app().request("/api/nope");
  assert.equal(res.status, 404);
  assert.equal((await res.json()).code, "not_found");
});
