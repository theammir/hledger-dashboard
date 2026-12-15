import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { UnavailableError, ValidationError } from "../../domain/errors.ts";
import { log } from "../../platform/log.ts";

const exec = promisify(execFile);

/**
 * Runs hledger. A missing binary is Unavailable; a non-zero exit is a
 * ValidationError carrying hledger's message with `root` stripped from paths,
 * plus the file and line of the first location it names. `input` goes to its
 * standard input, for `-f -`.
 */
export async function runHledger(
  bin: string,
  args: readonly string[],
  root?: string,
  input?: string,
): Promise<string> {
  const started = performance.now();
  // Caught: translates — hledger's exit and stderr become UnavailableError or a ValidationError
  // with the line.
  try {
    const running = exec(bin, [...args], { maxBuffer: 512 * 1024 * 1024 });
    // Caught: ignores — an hledger that fails before reading its input closes the pipe
    // (EPIPE); its exit status reports the failure below.
    running.child.stdin?.on("error", () => undefined);
    running.child.stdin?.end(input);
    const { stdout } = await running;
    // Each run's time, for the measurements of task 5 (LOG_LEVEL=debug); paths are left out.
    log.debug({
      event: "hledger.run",
      args: args.filter((a) => !a.includes("/")).join(" "),
      ms: Math.round(performance.now() - started),
      bytes: stdout.length,
    });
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
