// The check pipeline of ADR 0027: every check of a widget or a draft is a named
// entry here, run by one runner (server/src/app/checks.ts) in the widget editor,
// on the assistant's proposals and when a draft is saved. A check says, for each
// of those conditions, whether a finding rejects the change or only warns about it.
import type { FieldError } from "../errors.ts";

/** Where a change is checked. Reading, the preview and presets use the schema only. */
export type Condition = "editor" | "proposal" | "save";
export type Severity = "reject" | "warn";

/** A problem found by one check: the field, the message, and which check found it. */
export interface Finding extends FieldError {
  check: string;
  severity: Severity;
}

export interface Check<Subject> {
  /** `<stage>.<name>`; counted per model in assist_run (ADR 0027). */
  id: string;
  /** Conditions the check runs in; it does not run in the ones left out. */
  severity: Partial<Record<Condition, Severity>>;
  run(subject: Subject): FieldError[];
}

/** Rejects in every condition. */
export const ALWAYS: Check<unknown>["severity"] = {
  editor: "reject",
  proposal: "reject",
  save: "reject",
};

/** Runs the checks of one stage that apply to the condition. */
export function runChecks<Subject>(
  checks: readonly Check<Subject>[],
  subject: Subject,
  condition: Condition,
): Finding[] {
  return checks.flatMap((check) => {
    const severity = check.severity[condition];
    if (!severity) return [];
    return check.run(subject).map((e) => ({ ...e, check: check.id, severity }));
  });
}

export const rejects = (findings: readonly Finding[]) =>
  findings.filter((f) => f.severity === "reject");
export const warns = (findings: readonly Finding[]) =>
  findings.filter((f) => f.severity === "warn");

/** Findings whose paths gain a prefix, e.g. `changes.0.definition`. */
export function under(prefix: string, findings: readonly Finding[]): Finding[] {
  if (!prefix) return [...findings];
  return findings.map((f) => ({ ...f, path: f.path ? `${prefix}.${f.path}` : prefix }));
}
