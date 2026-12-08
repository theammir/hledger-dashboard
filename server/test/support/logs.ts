import { setLogSink } from "../../src/platform/log.ts";

/** Collects parsed log lines until restore() is called. */
export function captureLogs(): { lines: Array<Record<string, unknown>>; restore: () => void } {
  const lines: Array<Record<string, unknown>> = [];
  const restore = setLogSink({ write: (line) => lines.push(JSON.parse(line)) });
  return { lines, restore };
}
