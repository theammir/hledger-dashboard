import type {
  Readiness,
  ReadinessSnapshot,
  StartupStep,
  StartupStepStatus,
} from "../ports/jobs.ts";

/**
 * Start-up's progress, set by main.ts and read by `GET /api/ready` (ADR 0034). The
 * deploy script and the image's health check wait for `ready`; `/api/health` stays
 * the liveness check.
 */
export function createReadiness(): Readiness & {
  set(step: StartupStep, status: StartupStepStatus): void;
} {
  const steps: ReadinessSnapshot["steps"] = {
    ingest: "pending",
    data: "pending",
    index: "pending",
  };
  return {
    set(step, status) {
      steps[step] = status;
    },
    snapshot: () => ({ ready: steps.ingest === "done", steps: { ...steps } }),
  };
}
