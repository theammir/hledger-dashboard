// Business code throws these; one global handler turns them into responses
// (ADR 0012). Use cases never choose HTTP status codes.
export type ErrorCode = "validation" | "not_found" | "conflict" | "query_failed" | "unavailable";

export interface FieldError {
  path: string;
  message: string;
  /** The check that found it, when it comes from the check pipeline (ADR 0027). */
  check?: string | undefined;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  readonly errors: readonly FieldError[];

  constructor(
    message: string,
    errors: readonly FieldError[] = [],
    details?: Record<string, unknown>,
  ) {
    super("validation", message, details);
    this.errors = errors;
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("not_found", message, details);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("conflict", message, details);
  }
}

export class QueryFailedError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("query_failed", message, details);
  }
}

export class UnavailableError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("unavailable", message, details);
  }
}
