// The journal's remote for a test run (ADR 0030): a bare git repository seeded from
// the generated test journal in server/fixtures/journal/. The server under test
// clones it and pushes to it; the tests read it and push "someone else's" commits.
import { execFile } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { REPO_ROOT } from "./paths.ts";

const exec = promisify(execFile);
const FIXTURES = join(REPO_ROOT, "server/fixtures/journal");
const BRANCH = "main";

async function git(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await exec("git", args, { cwd, maxBuffer: 16 * 1024 * 1024 });
  return stdout.trim();
}

const author = ["-c", "user.name=Someone else", "-c", "user.email=someone@example.test"];

export interface JournalRemote {
  /** The bare repository's path on this machine. */
  path: string;
  /** The commit the branch points to. */
  head(): Promise<string>;
  /** Subjects of the branch's commits, newest first. */
  subjects(): Promise<string[]>;
  /** A file's content at the branch's head. */
  read(file: string): Promise<string>;
  /** Commits a change to one file from another clone and pushes it, as another device would. */
  push(file: string, change: (content: string) => string, message: string): Promise<string>;
}

/**
 * `journal` is the directory the remote starts from: the test journal by default, or
 * a generated one for the measurements (perf/journal/generate.ts).
 */
export async function createRemote(dir: string, journal = FIXTURES): Promise<JournalRemote> {
  const path = join(dir, "remote.git");
  // Shared 0777: the server in a container runs as another user than these tests,
  // and both write to this repository.
  await git(["init", "--quiet", "--bare", "--shared=0777", `--initial-branch=${BRANCH}`, path]);
  const seed = join(dir, "seed");
  mkdirSync(seed, { recursive: true });
  await git(["init", "--quiet", `--initial-branch=${BRANCH}`], seed);
  cpSync(journal, seed, { recursive: true });
  await git(["add", "--all"], seed);
  await git([...author, "commit", "--quiet", "-m", "Test journal"], seed);
  await git(["push", "--quiet", path, BRANCH], seed);
  return openRemote(path, dir);
}

/** A remote made by createRemote, from another process (Playwright's workers). */
export function openRemote(path: string, dir: string): JournalRemote {
  let clones = 0;
  return {
    path,
    head: () => git(["--git-dir", path, "rev-parse", BRANCH]),
    subjects: async () =>
      (await git(["--git-dir", path, "log", "--format=%s", BRANCH])).split("\n"),
    read: (file) => git(["--git-dir", path, "show", `${BRANCH}:${file}`]),
    async push(file, change, message) {
      const clone = join(dir, `clone-${process.pid}-${++clones}`);
      await git(["clone", "--quiet", "--branch", BRANCH, path, clone]);
      const target = join(clone, file);
      writeFileSync(target, change(readFileSync(target, "utf8")));
      await git([...author, "commit", "--quiet", "--all", "-m", message], clone);
      await git(["push", "--quiet", "origin", BRANCH], clone);
      return git(["rev-parse", "HEAD"], clone);
    },
  };
}
