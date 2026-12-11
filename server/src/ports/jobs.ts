import type { SyncTriggerKind } from "./state.ts";
export interface SyncTrigger {
  trigger(kind: SyncTriggerKind): { running: boolean };
}
