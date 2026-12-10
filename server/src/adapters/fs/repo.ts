// Stage A repository: a copy of the fixture journal in a temp directory, so
// saves never touch the committed fixtures. Revisions are content hashes.
// The server uses the git working copy (adapters/git); this one serves the
// tests that do not need git.
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, normalize, relative, sep } from "node:path";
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
    // Caught: recovers — a failed write must not block the next one; the caller still gets the
    // error.
    const run = queue.then(fn, fn);
    // Caught: recovers — keeps the queue going; `run` still rejects for the caller.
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
    commit: (request) =>
      serial(async () => {
        const current = await head();
        if (request.baseRevision !== undefined && current !== request.baseRevision) {
          throw new ConflictError("The journal changed since you opened it", { revision: current });
        }
        const known = await listAll(root);
        const changes = await request.changes(async (path) => {
          const absolute = inside(path);
          return known.includes(relative(root, absolute)) ? readFile(absolute, "utf8") : null;
        });
        const targets = changes.map((change) => ({ ...change, target: inside(change.path) }));
        if (targets.length === 0) return current;
        const staging = await mkdtemp(join(tmpdir(), "journal-staging-"));
        await cp(root, staging, { recursive: true });
        for (const { target, content } of targets) {
          const copy = join(staging, relative(root, target));
          await mkdir(dirname(copy), { recursive: true });
          await writeFile(copy, content);
        }
        await request
          .check(join(staging, options.main))
          .finally(() => rm(staging, { recursive: true, force: true }));
        for (const { target, content } of targets) {
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, content);
        }
        return head();
      }),
    fetch: () => serial(head),
  };
}
