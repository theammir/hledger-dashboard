// The git working copy against a local bare repository standing in for the
// author's remote (GitHub or Forgejo). "laptop" is a second clone: the author
// editing locally and pushing.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createGitRepo, seedBareRemote } from "../src/adapters/git/repo.ts";
import { git } from "../src/adapters/git/run.ts";
import { ConflictError, NotFoundError, ValidationError } from "../src/domain/errors.ts";
import { commitEdit } from "./support/repo.ts";

const SOURCE = fileURLToPath(new URL("../fixtures/journal/", import.meta.url));
const BRANCH = "main";
const ok = async () => {};
const author = { name: "dashboard", email: "dashboard@localhost" };

const tmp = await mkdtemp(join(tmpdir(), "git-repo-test-"));
after(() => rm(tmp, { recursive: true, force: true }));
let n = 0;

async function setup() {
  const base = join(tmp, String(++n));
  const remote = join(base, "remote.git");
  await seedBareRemote({ source: SOURCE, bare: remote, branch: BRANCH });
  const options = { remote, branch: BRANCH, dir: join(base, "copy"), main: "main.journal", author };
  const repo = await createGitRepo(options);
  const laptop = join(base, "laptop");
  await git(base, ["clone", "--quiet", remote, laptop]);
  const remoteHead = async () => (await git(remote, ["rev-parse", BRANCH])).trim();
  /** The author edits a file on another machine and pushes. */
  async function push(path: string, edit: (text: string) => string) {
    await git(laptop, ["pull", "--quiet", "--rebase"]);
    const file = join(laptop, path);
    await writeFile(file, edit(await readFile(file, "utf8")));
    await git(laptop, ["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-qam", "laptop"]);
    await git(laptop, ["push", "--quiet"]);
  }
  return { repo, options, remoteHead, push };
}

test("a web save is one commit, pushed to the remote", async () => {
  const { repo, remoteHead } = await setup();
  const head = await repo.head();
  assert.match(head, /^[0-9a-f]{40}$/);
  assert.equal(head, await remoteHead());
  const next = await commitEdit(
    repo,
    { path: "2025.journal", content: "; emptied\n", baseRevision: head },
    ok,
  );
  assert.notEqual(next, head);
  assert.equal(await remoteHead(), next);
  assert.equal(await repo.readFile("2025.journal"), "; emptied\n");
});

test("a server commit writes several files, reads the current ones, and needs no base", async () => {
  const { repo, remoteHead } = await setup();
  const before = await repo.head();
  const seen: Array<string | null> = [];
  const next = await repo.commit({
    message: "Add prices",
    changes: async (read) => {
      seen.push(await read("prices.journal"), await read("nope.journal"));
      return [
        { path: "2025.journal", content: "; one\n" },
        { path: "sub/new.journal", content: "; two\n" },
      ];
    },
    check: ok,
  });
  assert.notEqual(next, before);
  assert.equal(await remoteHead(), next);
  assert.match(seen[0] ?? "", /^P /m);
  assert.equal(seen[1], null);
  assert.equal(await repo.readFile("sub/new.journal"), "; two\n");
  const log = await git(join(tmp, String(n), "remote.git"), ["log", "-1", "--format=%s", BRANCH]);
  assert.equal(log.trim(), "Add prices");
  assert.equal(await repo.commit({ message: "x", changes: async () => [], check: ok }), next);
});

test("saving unchanged content makes no commit", async () => {
  const { repo } = await setup();
  const head = await repo.head();
  const content = await repo.readFile("2025.journal");
  assert.equal(
    await commitEdit(repo, { path: "2025.journal", content, baseRevision: head }, ok),
    head,
  );
});

test("a stale base revision is a conflict, and the second of two concurrent saves loses", async () => {
  const { repo } = await setup();
  const head = await repo.head();
  const results = await Promise.allSettled([
    commitEdit(repo, { path: "2024.journal", content: "; a\n", baseRevision: head }, ok),
    commitEdit(repo, { path: "2024.journal", content: "; b\n", baseRevision: head }, ok),
  ]);
  assert.equal(results[0].status, "fulfilled");
  assert.ok(results[1].status === "rejected" && results[1].reason instanceof ConflictError);
  assert.equal(await repo.readFile("2024.journal"), "; a\n");
});

test("a failing check commits nothing", async () => {
  const { repo, remoteHead } = await setup();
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
  assert.equal(await remoteHead(), head);
});

test("paths outside the working copy, or inside .git, are not found", async () => {
  const { repo } = await setup();
  const head = await repo.head();
  for (const path of ["../remote.git/HEAD", "/etc/hosts", "a/../../x.journal", ".git/config"]) {
    await assert.rejects(repo.readFile(path), NotFoundError, path);
    await assert.rejects(
      commitEdit(repo, { path, content: "x", baseRevision: head }, ok),
      NotFoundError,
      path,
    );
  }
});

test("fetch fast-forwards to what the author pushed", async () => {
  const { repo, push, remoteHead } = await setup();
  await push("2025.journal", (text) => `${text}\n; from the laptop\n`);
  assert.notEqual(await repo.head(), await remoteHead());
  assert.equal(await repo.fetch(), await remoteHead());
  assert.match(await repo.readFile("2025.journal"), /from the laptop/);
});

test("a save after the remote moved elsewhere is rebased and pushed", async () => {
  const { repo, options, push, remoteHead } = await setup();
  const head = await repo.head();
  await push("2024.journal", (text) => `${text}\n; laptop edit\n`);
  const next = await commitEdit(
    repo,
    { path: "2025.journal", content: "; web edit\n", baseRevision: head },
    ok,
  );
  assert.equal(next, await remoteHead());
  assert.match(await repo.readFile("2024.journal"), /laptop edit/);
  assert.equal(await repo.readFile("2025.journal"), "; web edit\n");
  // The rebase commits as the configured author, not as whatever the machine's git
  // would guess: on Linux it guesses nothing and the rebase fails.
  const identity = await git(options.dir, ["log", "-1", "--format=%an <%ae> / %cn <%ce>"]);
  assert.equal(
    identity.trim(),
    "dashboard <dashboard@localhost> / dashboard <dashboard@localhost>",
  );
});

test("a save that conflicts with the remote is refused and nothing is pushed", async () => {
  const { repo, push, remoteHead } = await setup();
  const head = await repo.head();
  await push("2025.journal", () => "; laptop rewrote this\n");
  const pushed = await remoteHead();
  await assert.rejects(
    commitEdit(
      repo,
      { path: "2025.journal", content: "; web rewrote it\n", baseRevision: head },
      ok,
    ),
    (error: unknown) => error instanceof ConflictError && error.details?.revision === pushed,
  );
  assert.equal(await remoteHead(), pushed);
  assert.equal(await repo.head(), pushed);
  assert.equal(await repo.readFile("2025.journal"), "; laptop rewrote this\n");
});

test("reopening an existing working copy resets files left half-written", async () => {
  const { repo, options } = await setup();
  const head = await repo.head();
  const before = await repo.readFile("2025.journal");
  await writeFile(join(options.dir, "2025.journal"), "half-written");
  await writeFile(join(options.dir, "stray.tmp"), "x");
  const reopened = await createGitRepo(options);
  assert.equal(await reopened.head(), head);
  assert.equal(await reopened.readFile("2025.journal"), before);
  await assert.rejects(reopened.readFile("stray.tmp"), NotFoundError);
});
