// Runs git in the working copy. A missing binary or an unreachable remote is
// Unavailable (ADR 0012); callers that expect a failure (a rejected push, a
// rebase conflict) use `tryGit` and look at the exit code themselves.
import { execFile } from "node:child_process";
import { UnavailableError } from "../../domain/errors.ts";

export interface GitResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

// Never wait for a password prompt: the server has no terminal, so a remote that
// needs credentials must get them from ssh keys or a credential helper.
const ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" };

export function tryGit(cwd: string, args: readonly string[]): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      [...args],
      { cwd, env: ENV, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error && (error as NodeJS.ErrnoException).code === "ENOENT") {
          reject(new UnavailableError("git was not found"));
          return;
        }
        resolve({ ok: !error, stdout, stderr });
      },
    );
  });
}

export async function git(cwd: string, args: readonly string[]): Promise<string> {
  const result = await tryGit(cwd, args);
  if (!result.ok) {
    const message = result.stderr.trim().split("\n").slice(-3).join(" ");
    throw new UnavailableError(`git ${args[0]} failed: ${message}`);
  }
  return result.stdout;
}
