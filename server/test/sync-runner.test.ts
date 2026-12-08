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
