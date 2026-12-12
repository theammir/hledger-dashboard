// A working copy reached through a symlink: on macOS /tmp is /private/tmp, and so is
// the temp directory a save is checked in. hledger names the main file as given but
// included files by their real path.
// FEEDBACK(task3): with DATA_DIR under /tmp, the editor could open only main.journal.
// See tasks/task3/ai/08-feedback-tmp-symlink.md
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createHledgerLedger } from "../src/adapters/hledger/ledger.ts";
import { createFiles } from "../src/app/files.ts";
import { ValidationError } from "../src/domain/errors.ts";
import type { Repo } from "../src/ports/repo.ts";

const ledger = createHledgerLedger();

/** main.journal including years/2025.journal, and the path of main.journal through a symlink. */
function linkedJournal(year: string): string {
  const real = realpathSync(mkdtempSync(join(tmpdir(), "linked-")));
  mkdirSync(join(real, "journal", "years"), { recursive: true });
  writeFileSync(join(real, "journal", "main.journal"), "include years/2025.journal\n");
  writeFileSync(join(real, "journal", "years", "2025.journal"), year);
  symlinkSync(join(real, "journal"), join(real, "link"));
  return join(real, "link", "main.journal");
}

const BALANCED = "2025-01-01 x\n  a  1 UAH\n  b\n";

test("the editor's files are relative to the main file's directory", async () => {
  const main = linkedJournal(BALANCED);
  const repo = { mainFile: () => main } as unknown as Repo;
  const files = await createFiles({ ledger, repo }).known();
  assert.deepEqual(files.sort(), ["main.journal", "years/2025.journal"]);
});

test("a transaction's source file is relative to the main file's directory", async () => {
  const snap = await ledger.snapshot(linkedJournal(BALANCED));
  assert.deepEqual(
    snap.txns.map((t) => t.sourceFile),
    ["years/2025.journal"],
  );
});

test("a failed check names the file relative to the main file's directory", async () => {
  const main = linkedJournal("2025-01-01 x\n  a  1 UAH\n  b  1 UAH\n");
  await assert.rejects(
    ledger.check(main),
    (error: unknown) =>
      error instanceof ValidationError &&
      error.details?.file === "years/2025.journal" &&
      !error.message.includes("/private/"),
  );
});
