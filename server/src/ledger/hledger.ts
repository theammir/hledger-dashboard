import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Path to the hledger binary; overridable for tests and non-Nix installs. */
export const HLEDGER_BIN = process.env.HLEDGER_BIN ?? "hledger";

/** Returns the hledger version string, e.g. "1.52.4". Throws if the binary is missing. */
export async function hledgerVersion(): Promise<string> {
  const { stdout } = await run(HLEDGER_BIN, ["--version"]);
  const match = /hledger (\S+?),?\s/.exec(stdout);
  if (!match?.[1]) throw new Error(`unexpected hledger --version output: ${stdout}`);
  return match[1];
}
