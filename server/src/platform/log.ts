// The logger is ambient rather than injected (ADR 0011): threading it through
// every function is the burden the author wanted to avoid. Tests swap the sink.
import { pino } from "pino";
import { currentProcess } from "./context.ts";

export interface LogSink {
  write(line: string): void;
}

let sink: LogSink = process.stdout;

export const log = pino(
  {
    level: process.env.LOG_LEVEL ?? "info",
    base: null,
    mixin() {
      const context = currentProcess();
      if (!context) return {};
      return context.causedBy
        ? { processId: context.processId, kind: context.kind, causedBy: context.causedBy }
        : { processId: context.processId, kind: context.kind };
    },
  },
  { write: (line: string) => sink.write(line) },
);

/** Replaces where log lines go; returns a function that restores the previous sink. */
export function setLogSink(next: LogSink): () => void {
  const previous = sink;
  sink = next;
  return () => {
    sink = previous;
  };
}
