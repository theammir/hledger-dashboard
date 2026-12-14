// Which journal a measurement runs on, and how its results are named.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { JOURNALS_DIR, REPO_ROOT } from "../paths.ts";

/** `test` is the test journal in server/fixtures/journal/; `10y` etc. are generated. */
export function journalDir(name: string): string {
  const dir =
    name === "test" ? join(REPO_ROOT, "server/fixtures/journal") : join(JOURNALS_DIR, name);
  if (!existsSync(join(dir, "main.journal"))) {
    throw new Error(`No journal at ${dir}; run \`make journal\` first.`);
  }
  return dir;
}

export const resultName = (sha: string, journal: string, kind: string) =>
  `${sha.slice(0, 7)}-${journal}-${kind}`;
