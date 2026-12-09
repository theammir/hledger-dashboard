import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { dailyLogFiles, teeSinks } from "../src/adapters/logs/daily-files.ts";
import { ConflictError, ValidationError } from "../src/domain/errors.ts";
import { currentProcess, isProcessId, newProcessId, runProcess } from "../src/platform/context.ts";
import { log, setLogSink } from "../src/platform/log.ts";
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

test("log lines also go to one file per UTC day, and files older than the limit are deleted", async () => {
  const dir = await mkdtemp(join(tmpdir(), "logs-test-"));
  try {
    await writeFile(join(dir, "2026-11-01.jsonl"), "old\n");
    await writeFile(join(dir, "2026-11-20.jsonl"), "kept\n");
    await writeFile(join(dir, "notes.txt"), "not a log\n");
    let now = new Date("2026-12-09T23:59:59Z");
    const files = dailyLogFiles({ dir, keepDays: 21, now: () => now });
    const lines: string[] = [];
    const restore = setLogSink(teeSinks({ write: (line) => lines.push(line) }, files));
    try {
      log.info({ event: "first" });
      now = new Date("2026-12-10T00:00:01Z");
      log.info({ event: "second" });
    } finally {
      restore();
      files.close();
    }
    assert.deepEqual((await readdir(dir)).sort(), [
      "2026-11-20.jsonl",
      "2026-12-09.jsonl",
      "2026-12-10.jsonl",
      "notes.txt",
    ]);
    const read = async (name: string) =>
      (await readFile(join(dir, name), "utf8"))
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l).event);
    assert.deepEqual(await read("2026-12-09.jsonl"), ["first"]);
    assert.deepEqual(await read("2026-12-10.jsonl"), ["second"]);
    assert.equal(lines.length, 2, "stdout gets every line too");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
