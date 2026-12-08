import type { ErrorHandler, NotFoundHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { AppError, type ErrorCode, type FieldError, ValidationError } from "../domain/errors.ts";
import { currentProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { HttpEnv } from "./env.ts";
import { RequestValidationError } from "./validate.ts";

/** RFC 9457 problem details, plus our stable code and the process id. */
export interface Problem {
  type: string;
  title: string;
  status: number;
  code: ErrorCode | "internal";
  detail: string;
  processId: string;
  errors?: readonly FieldError[];
  details?: Readonly<Record<string, unknown>>;
}

const STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  validation: 422,
  not_found: 404,
  conflict: 409,
  query_failed: 422,
  unavailable: 503,
};

function respond(c: Parameters<ErrorHandler<HttpEnv>>[1], problem: Problem) {
  return c.body(JSON.stringify(problem), problem.status as ContentfulStatusCode, {
    "Content-Type": "application/problem+json",
  });
}

function processIdOf(c: Parameters<ErrorHandler<HttpEnv>>[1]): string {
  return c.get("processId") ?? currentProcess()?.processId ?? "";
}

export const onError: ErrorHandler<HttpEnv> = (error, c) => {
  if (error instanceof AppError) {
    const status = error instanceof RequestValidationError ? 400 : STATUS[error.code];
    log.warn({ event: "http.error", code: error.code, message: error.message });
    const problem: Problem = {
      type: "about:blank",
      title: error.name,
      status,
      code: error.code,
      detail: error.message,
      processId: processIdOf(c),
    };
    if (error instanceof ValidationError && error.errors.length > 0) problem.errors = error.errors;
    if (error.details) problem.details = error.details;
    return respond(c, problem);
  }
  log.error({ event: "http.unhandled", err: error }, "unhandled error");
  return respond(c, {
    type: "about:blank",
    title: "Internal Server Error",
    status: 500,
    code: "internal",
    detail: "Unexpected error. The server log has the details under this processId.",
    processId: processIdOf(c),
  });
};

export const notFound: NotFoundHandler<HttpEnv> = (c) =>
  respond(c, {
    type: "about:blank",
    title: "NotFoundError",
    status: 404,
    code: "not_found",
    detail: `No route for ${c.req.method} ${c.req.path}`,
    processId: processIdOf(c),
  });
