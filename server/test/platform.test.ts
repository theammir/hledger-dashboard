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
