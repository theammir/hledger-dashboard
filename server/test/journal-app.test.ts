import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Journal } from "../src/app/journal.ts";
import { ConflictError, NotFoundError, ValidationError } from "../src/domain/errors.ts";
import type { Deps } from "../src/ports/deps.ts";
import type { DashboardEvent } from "../src/ports/events.ts";
import { createTestDeps, testUseCases } from "./support/deps.ts";

let deps: Deps;
let journal: Journal;
beforeEach(async () => {
  deps = await createTestDeps();
  journal = testUseCases(deps).journal;
});

test("files are listed relative to the working copy", async () => {
  const { files } = await journal.list();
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
  const file = await journal.read("2025.journal");
  const content = `${file.content}2025-12-31 * Late coffee\n    Expenses:Food:Restaurants  100 UAH\n    Assets:Cash\n`;
  const { revision } = await journal.save({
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
  const file = await journal.read("2025.journal");
  await assert.rejects(
    journal.save({
      path: "2025.journal",
      content: "2025-01-01 Unbalanced\n    Assets:Cash  1 UAH\n    Assets:Cash  2 UAH\n",
      baseRevision: file.revision,
    }),
    (error: unknown) => error instanceof ValidationError && error.details?.file === "2025.journal",
  );
  assert.equal((await journal.read("2025.journal")).content, file.content);
});

test("a stale base revision is a conflict", async () => {
  await assert.rejects(
    journal.save({ path: "2025.journal", content: "", baseRevision: "stale" }),
    ConflictError,
  );
});

test("unknown and escaping paths are not found", async () => {
  for (const path of ["nope.journal", "../package.json", "/etc/hosts"]) {
    await assert.rejects(journal.read(path), NotFoundError, path);
    await assert.rejects(
      journal.save({ path, content: "", baseRevision: "x" }),
      NotFoundError,
      path,
    );
  }
});
