// Business-process context (ADR 0011). The three entry points (HTTP middleware,
// sync runner, price timer) open a context with runProcess(); everything they
// call, including adapters, can read it without passing it around.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUIDv7 } from "node:crypto";

export type ProcessKind = "http" | "sync" | "prices" | "startup" | "assist";

export interface ProcessContext {
  readonly processId: string;
  readonly kind: ProcessKind;
  readonly causedBy?: readonly string[] | undefined;
}

const storage = new AsyncLocalStorage<ProcessContext>();
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function newProcessId(): string {
  return randomUUIDv7();
}

export function isProcessId(value: string): boolean {
  return UUID_V7.test(value);
}

export function currentProcess(): ProcessContext | undefined {
  return storage.getStore();
}

export function runProcess<T>(
  kind: ProcessKind,
  fn: () => Promise<T>,
  options: { processId?: string | undefined; causedBy?: readonly string[] | undefined } = {},
): Promise<T> {
  const context: ProcessContext = {
    processId: options.processId ?? newProcessId(),
    kind,
    causedBy: options.causedBy,
  };
  return storage.run(context, fn);
}
