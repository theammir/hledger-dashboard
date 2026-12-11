import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createFsRepo } from "../src/adapters/fs/repo.ts";
import { ConflictError, NotFoundError, ValidationError } from "../src/domain/errors.ts";
import { commitEdit } from "./support/repo.ts";

const SOURCE = fileURLToPath(new URL("../fixtures/journal/", import.meta.url));
const ok = async () => {};

test("the working copy is a copy: edits never touch the fixtures", async () => {
  const fixture = join(SOURCE, "2025.journal");
  const original = readFileSync(fixture, "utf8");
  const repo = await createFsRepo({ source: SOURCE, main: "main.journal" });
  const head = await repo.head();
  const next = await commitEdit(
    repo,
    { path: "2025.journal", content: "; emptied\n", baseRevision: head },
    ok,
  );
  assert.notEqual(next, head);
  assert.equal(await repo.readFile("2025.journal"), "; emptied\n");
  assert.equal(readFileSync(fixture, "utf8"), original);
});

test("a stale base revision is a conflict, and the second of two concurrent saves loses", async () => {
  const repo = await createFsRepo({ source: SOURCE, main: "main.journal" });
  const head = await repo.head();
  const results = await Promise.allSettled([
    commitEdit(repo, { path: "2024.journal", content: "; a\n", baseRevision: head }, ok),
    commitEdit(repo, { path: "2024.journal", content: "; b\n", baseRevision: head }, ok),
  ]);
  assert.equal(results[0].status, "fulfilled");
  assert.ok(results[1].status === "rejected" && results[1].reason instanceof ConflictError);
  assert.equal(await repo.readFile("2024.journal"), "; a\n");
});

test("a failing check leaves the working copy unchanged", async () => {
  const repo = await createFsRepo({ source: SOURCE, main: "main.journal" });
  const head = await repo.head();
  const before = await repo.readFile("2025.journal");
  await assert.rejects(
    commitEdit(repo, { path: "2025.journal", content: "garbage", baseRevision: head }, async () => {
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
      commitEdit(repo, { path, content: "x", baseRevision: head }, ok),
      NotFoundError,
      path,
    );
  }
});
