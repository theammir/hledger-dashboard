// Stage B repository: a git working copy owned by this server (ADR 0007). It is
// the only writer of the copy, and every git operation runs through one queue, so
// a fetch never interleaves with a commit. Revisions are commit SHAs.
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, normalize, relative, sep } from "node:path";
import { ConflictError, NotFoundError } from "../../domain/errors.ts";
import { log } from "../../platform/log.ts";
import type { Repo } from "../../ports/repo.ts";
import { git, tryGit } from "./run.ts";

export interface GitRepoOptions {
  /** Any URL or path git can clone and push to. */
  remote: string;
  branch: string;
  /** Where the working copy lives; cloned on first start. */
  dir: string;
  /** Main journal, relative to the repository root. */
  main: string;
  author: { name: string; email: string };
}

export async function createGitRepo(options: GitRepoOptions): Promise<Repo> {
  const root = options.dir;
  const upstream = `origin/${options.branch}`;
  const run = (args: readonly string[]) => git(root, args);
  const attempt = (args: readonly string[]) => tryGit(root, args);

  if (existsSync(join(root, ".git"))) {
    await run(["remote", "set-url", "origin", options.remote]);
    // Left over only if the server stopped in the middle of a write.
    if ((await run(["status", "--porcelain"])).trim() !== "") {
      log.warn({ event: "git.dirty_reset", dir: root });
      await attempt(["rebase", "--abort"]);
      await run(["reset", "--hard", "HEAD"]);
      await run(["clean", "-fd"]);
    }
  } else {
    await mkdir(dirname(root), { recursive: true });
    await git(dirname(root), ["clone", "--branch", options.branch, options.remote, root]);
  }
  // Every commit git makes here, including those a rebase rewrites, needs a committer.
  // Without one in the copy's own config git falls back to the machine's: on a Mac it
  // makes one up from the host name, but on Linux (CI, the Docker image) it refuses,
  // and a save that only needed a rebase would fail as if it conflicted.
  await run(["config", "user.name", options.author.name]);
  await run(["config", "user.email", options.author.email]);

  const inside = (path: string): string => {
    const parts = normalize(path).split(sep);
    if (isAbsolute(path) || parts.includes("..") || parts[0] === ".git") {
      throw new NotFoundError(`No journal file ${path}`);
    }
    return join(root, ...parts);
  };

  const head = async () => (await run(["rev-parse", "HEAD"])).trim();
  const isAncestor = async (a: string, b: string) =>
    (await attempt(["merge-base", "--is-ancestor", a, b])).ok;

  async function readOrNull(path: string): Promise<string | null> {
    // Caught: recovers — a missing file reads as null; anything else is rethrown.
    try {
      return await readFile(inside(path), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  /**
   * Pushes local commits. If the remote moved, rebases onto it and pushes again.
   * On a rebase conflict nothing is pushed: the rebase is aborted and the error
   * says so; `dropLocal` also resets the copy to the remote (a web save that
   * cannot apply is returned to the editor, ADR 0007).
   */
  async function publish(dropLocal: boolean): Promise<void> {
    if ((await attempt(["push", "origin", `HEAD:${options.branch}`])).ok) return;
    await run(["fetch", "origin", options.branch]);
    if (await isAncestor(upstream, "HEAD")) {
      await run(["push", "origin", `HEAD:${options.branch}`]); // not a race: report the error
      return;
    }
    if (!(await attempt(["rebase", upstream])).ok) {
      await attempt(["rebase", "--abort"]);
      if (dropLocal) await run(["reset", "--hard", upstream]);
      throw new ConflictError("The remote changed the same lines; nothing was pushed", {
        revision: await head(),
      });
    }
    await run(["push", "origin", `HEAD:${options.branch}`]);
  }

  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    // Caught: recovers — a failed git step must not block the next one; the caller still gets the
    // error.
    const next = queue.then(fn, fn);
    // Caught: recovers — keeps the queue going; `next` still rejects for the caller.
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    mainFile: () => join(root, options.main),
    head: () => serial(head),

    async readFile(path) {
      const text = await readOrNull(path);
      if (text === null) throw new NotFoundError(`No journal file ${path}`);
      return text;
    },

    commit: (request) =>
      serial(async () => {
        const current = await head();
        if (request.baseRevision !== undefined && current !== request.baseRevision) {
          throw new ConflictError("The journal changed since you opened it", { revision: current });
        }
        const changes = await request.changes(readOrNull);
        const targets = changes.map((change) => ({ ...change, target: inside(change.path) }));
        if (targets.length === 0) return current;
        const staging = await mkdtemp(join(tmpdir(), "journal-staging-"));
        try {
          await cp(root, staging, { recursive: true, filter: (src) => src !== join(root, ".git") });
          for (const { target, content } of targets) {
            const copy = join(staging, relative(root, target));
            await mkdir(dirname(copy), { recursive: true });
            await writeFile(copy, content);
          }
          await request.check(join(staging, options.main));
        } finally {
          await rm(staging, { recursive: true, force: true });
        }
        for (const { target, content } of targets) {
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, content);
        }
        await run(["add", "--", ...targets.map(({ target }) => relative(root, target))]);
        if ((await run(["status", "--porcelain"])).trim() === "") return current;
        await run(["commit", "--quiet", "-m", request.message]);
        await publish(true);
        return head();
      }),

    fetch: () =>
      serial(async () => {
        await run(["fetch", "origin", options.branch]);
        if (await isAncestor("HEAD", upstream)) {
          await run(["merge", "--ff-only", "--quiet", upstream]);
        } else {
          // Local commits the remote does not have: a push that failed earlier.
          await publish(false);
        }
        return head();
      }),
  };
}

/**
 * Development and tests: a bare repository seeded with the files of `source`, to
 * stand in for the author's remote when JOURNAL_REMOTE is not set.
 */
export async function seedBareRemote(options: {
  source: string;
  bare: string;
  branch: string;
}): Promise<void> {
  if (existsSync(options.bare)) return;
  await mkdir(options.bare, { recursive: true });
  await git(options.bare, ["init", "--quiet", "--bare", "-b", options.branch]);
  const work = await mkdtemp(join(tmpdir(), "journal-seed-"));
  try {
    await cp(options.source, work, { recursive: true });
    await git(work, ["init", "--quiet", "-b", options.branch]);
    await git(work, ["add", "-A"]);
    await git(work, [
      "-c",
      "user.name=seed",
      "-c",
      "user.email=seed@localhost",
      "commit",
      "--quiet",
      "-m",
      "Seed from the test journal",
    ]);
    await git(work, ["push", "--quiet", options.bare, options.branch]);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
