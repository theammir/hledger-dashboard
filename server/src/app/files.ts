import { realpath } from "node:fs/promises";
import { dirname, relative } from "node:path";
import type { Deps } from "../ports/deps.ts";

/** The journal files hledger reads; used by the journal editor and the prices file setting. */
export function createFiles(deps: Pick<Deps, "ledger" | "repo">) {
  const { ledger, repo } = deps;

  /**
   * Journal files hledger reads, relative to the directory of the main file. hledger
   * names the main file as it was given but included files by their real path, so
   * both sides are resolved: otherwise a working copy reached through a symlink
   * (/tmp is /private/tmp on macOS) lists every included file as "../…".
   */
  // FEEDBACK(task3): with DATA_DIR under /tmp, only main.journal could be opened.
  // See tasks/task3/ai/08-feedback-tmp-symlink.md
  async function known(): Promise<string[]> {
    const main = repo.mainFile();
    const root = await realpath(dirname(main));
    const files = await ledger.files(main);
    return Promise.all(files.map(async (file) => relative(root, await realpath(file))));
  }

  return { known };
}
export type Files = ReturnType<typeof createFiles>;
