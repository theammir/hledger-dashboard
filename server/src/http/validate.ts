import { ValidationError } from "../domain/errors.ts";

/** A request that does not match its schema: 400, unlike content rules (422). */
export class RequestValidationError extends ValidationError {}

type PathSegment = PropertyKey | { key: PropertyKey };
type Issue = { message: string; path?: ReadonlyArray<PathSegment> | undefined };

/** Hook for sValidator(): turns schema issues into RequestValidationError. */
export function onInvalid(
  result: { success: true } | { success: false; error: ReadonlyArray<Issue> },
): void {
  if (result.success) return;
  throw new RequestValidationError(
    "The request does not match the expected shape",
    result.error.map((issue) => ({
      path: (issue.path ?? [])
        .map((segment) => String(typeof segment === "object" ? segment.key : segment))
        .join("."),
      message: issue.message,
    })),
  );
}
