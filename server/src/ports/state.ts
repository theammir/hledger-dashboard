import type { Grid, Widget, WidgetDefinition, WidgetOrigin } from "../domain/widget.ts";
import type { PriceRow } from "./ledger.ts";
export interface Settings {
  mainCurrency: string;
  version: number;
}
export interface NewWidget {
  definition: WidgetDefinition;
  grid: Grid;
  origin: WidgetOrigin;
}
export type SyncTriggerKind = "webhook" | "poll" | "manual" | "save";
export interface SyncRun {
  processId: string;
  trigger: SyncTriggerKind;
  causedBy: string[];
  startedAt: string;
  finishedAt: string;
  outcome: "ok" | "skipped" | "failed";
  revision: string | null;
  errorCode: string | null;
}
export interface StateStore {
  getSettings(): Promise<Settings>;
  saveSettings(next: { mainCurrency: string }, expectedVersion: number): Promise<Settings>;
  listWidgets(): Promise<Widget[]>;
  getWidget(id: string): Promise<Widget>;
  insertWidget(widget: NewWidget): Promise<Widget>;
  updateWidget(
    id: string,
    patch: { definition: WidgetDefinition; grid: Grid },
    expectedVersion: number,
  ): Promise<Widget>;
  deleteWidget(id: string, expectedVersion: number): Promise<void>;
  addPendingPrices(rows: readonly PriceRow[]): Promise<number>;
  pendingPrices(): Promise<PriceRow[]>;
  recordSyncRun(run: SyncRun): Promise<void>;
  syncRuns(limit: number): Promise<SyncRun[]>;
}
