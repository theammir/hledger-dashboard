import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { UnavailableError, ValidationError } from "../../domain/errors.ts";

const exec = promisify(execFile);

/**
 * Runs hledger. A missing binary is Unavailable; a non-zero exit is a
 * ValidationError carrying hledger's message with `root` stripped from paths,
 * plus the file and line of the first location it names.
 */
export async function runHledger(
  bin: string,
  args: readonly string[],
  root?: string,
): Promise<string> {
  // Caught: translates — hledger's exit and stderr become UnavailableError or a ValidationError
  // with the line.
  try {
    const { stdout } = await exec(bin, [...args], { maxBuffer: 512 * 1024 * 1024 });
    return stdout;
  } catch (error) {
    const failure = error as { code?: unknown; stderr?: unknown };
    if (failure.code === "ENOENT")
      throw new UnavailableError(`hledger binary "${bin}" was not found`);
    let message = String(failure.stderr ?? error)
      .replace(/^hledger: Error: /m, "")
      .trim();
    if (root) message = message.split(`${root}/`).join("");
    const location = /([^\s:"]+\.(?:journal|j|hledger|ledger)):(\d+)/.exec(message);
    throw new ValidationError(
      message,
      [],
      location ? { file: location[1], line: Number(location[2]) } : undefined,
    );
  }
}
