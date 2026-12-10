import { relative } from "node:path";
import type { Deps } from "../ports/deps.ts";

/** The journal files hledger reads; used by the journal editor and the prices file setting. */
export function createFiles(deps: Pick<Deps, "ledger" | "repo">) {
  const { ledger, repo } = deps;

  /** Journal files hledger reads, relative to the directory of the main file. */
  async function known(): Promise<string[]> {
    const main = repo.mainFile();
    const root = main.slice(0, main.lastIndexOf("/"));
    return (await ledger.files(main)).map((file) => relative(root, file));
  }

  return { known };
}
export type Files = ReturnType<typeof createFiles>;
