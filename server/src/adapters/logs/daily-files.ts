// Log lines also go to one JSON-lines file per day in DATA_DIR/logs (ADR 0022), so a
// server started from a terminal keeps its logs, the assistant's turns included.
// The file is named by the UTC date, like the timestamps in the lines.
import { closeSync, mkdirSync, openSync, readdirSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import type { LogSink } from "../../platform/log.ts";

const FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;

/**
 * A sink that writes each line to `dir/YYYY-MM-DD.jsonl`. Opening a new day's file
 * deletes the files older than `keepDays`. Writes are synchronous, like pino's own
 * stdout, so a crash does not lose the lines that explain it.
 */
export function dailyLogFiles(options: {
  dir: string;
  keepDays: number;
  now?: () => Date;
}): LogSink & { close(): void } {
  const now = options.now ?? (() => new Date());
  mkdirSync(options.dir, { recursive: true });
  let day = "";
  let fd: number | null = null;

  function prune(today: string) {
    const oldest = new Date(`${today}T00:00:00Z`);
    oldest.setUTCDate(oldest.getUTCDate() - options.keepDays + 1);
    const cutoff = oldest.toISOString().slice(0, 10);
    for (const name of readdirSync(options.dir)) {
      const date = FILE.exec(name)?.[1];
      if (date && date < cutoff) rmSync(join(options.dir, name), { force: true });
    }
  }

  return {
    write(line: string) {
      // Caught: recovers — a full disk must not stop the server; stdout still has the line.
      try {
        const today = now().toISOString().slice(0, 10);
        if (today !== day || fd === null) {
          if (fd !== null) closeSync(fd);
          fd = null;
          fd = openSync(join(options.dir, `${today}.jsonl`), "a");
          day = today;
          prune(today);
        }
        writeSync(fd, line);
      } catch (error) {
        process.stderr.write(`log file: ${(error as Error).message}\n`);
      }
    },
    close() {
      if (fd !== null) closeSync(fd);
      fd = null;
    },
  };
}

/** Writes every line to each sink in turn. */
export function teeSinks(...sinks: LogSink[]): LogSink {
  return {
    write(line: string) {
      for (const sink of sinks) sink.write(line);
    },
  };
}
