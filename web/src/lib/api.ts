import type { AppType } from "@hledger-dashboard/server/app";
import { hc } from "hono/client";
import { uuidv7 } from "./process-id.ts";

export interface Problem {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  processId: string;
  errors?: Array<{ path: string; message: string }>;
  details?: Record<string, unknown>;
}

export class ApiError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem) {
    super(problem.detail);
    this.problem = problem;
  }
}

export type Client = ReturnType<typeof hc<AppType>>;

/**
 * One business process per user action (ADR 0011): every request made for the
 * action carries the same X-Process-Id, which error toasts show for log lookup.
 */
export function startAction(): { processId: string; api: Client } {
  const processId = uuidv7();
  return { processId, api: hc<AppType>("/", { headers: { "X-Process-Id": processId } }) };
}

type JsonOf<R> = R extends { json(): Promise<infer J> } ? J : never;

export async function unwrap<R extends { ok: boolean; status: number; json(): Promise<unknown> }>(
  request: Promise<R>,
): Promise<JsonOf<R>> {
  const res = await request;
  if (res.ok) return (res.status === 204 ? undefined : await res.json()) as JsonOf<R>;
  // Caught: recovers — a response that is not problem+json becomes a generic problem.
  const body = (await res.json().catch(() => null)) as Problem | null;
  throw new ApiError(
    body ?? {
      type: "about:blank",
      title: "Error",
      status: res.status,
      code: "internal",
      detail: `HTTP ${res.status}`,
      processId: "",
    },
  );
}
