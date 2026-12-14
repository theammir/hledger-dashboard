import type { SyncTriggerKind } from "./state.ts";
export interface SyncTrigger {
  trigger(kind: SyncTriggerKind): { running: boolean };
}

/**
 * What start-up has done so far (ADR 0034). The server listens once the structure
 * migrations and the seed are done; it is ready once the first ingest is done too.
 * The deferred migration steps (data updates, indexes) never hold readiness.
 */
export type StartupStep = "ingest" | "data" | "index";
export type StartupStepStatus = "pending" | "running" | "done" | "failed";
export interface ReadinessSnapshot {
  ready: boolean;
  steps: Record<StartupStep, StartupStepStatus>;
}
export interface Readiness {
  snapshot(): ReadinessSnapshot;
}
