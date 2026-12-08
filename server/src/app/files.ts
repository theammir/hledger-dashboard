import { relative } from "node:path";
import type { Deps } from "../ports/deps.ts";

/** Journal files hledger reads, relative to the directory of the main file. */
export async function knownFiles(deps: Pick<Deps, "ledger" | "repo">): Promise<string[]> {
  const main = deps.repo.mainFile();
  const root = main.slice(0, main.lastIndexOf("/"));
  return (await deps.ledger.files(main)).map((file) => relative(root, file));
}
