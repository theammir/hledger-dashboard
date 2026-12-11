import type {
  Grid,
  Section,
  SectionInput,
  Widget,
  WidgetDefinition,
  WidgetOrigin,
} from "../domain/widget.ts";
import type { PriceRow } from "./ledger.ts";
export interface Settings {
  mainCurrency: string;
  /** Journal file, relative to the repository root, that pending prices are written to. */
  pricesFile: string;
  version: number;
}
export type SettingsPatch = Partial<Omit<Settings, "version">>;
/** `source: "manual"` means never fetched; quote and ticker are then null (ADR 0017). */
export interface PriceSourceInput {
  commodity: string;
  source: string;
  quote: string | null;
  ticker: string | null;
}
export interface PriceSourceConfig extends PriceSourceInput {
  version: number;
  updatedAt: string;
}
export type PendingPrice = PriceRow & { source?: string | undefined };
export interface NewWidget {
  sectionId: string;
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
/** How one assistant prompt ended (ADR 0022). */
export type AssistOutcome = "proposed" | "answered" | "rejected" | "failed";
export interface AssistRun {
  processId: string;
  startedAt: string;
  durationMs: number;
  model: string;
  sectionId: string;
  outcome: AssistOutcome;
  rounds: number;
  failedProposals: number;
  /** Rejections of the model's proposals by check id (ADR 0027). */
  rejectedChecks: Record<string, number>;
  promptTokens: number;
  completionTokens: number;
  /** The provider's figure, summed over the rounds; null when it reported none. */
  cost: number | null;
  errorCode: string | null;
}
export interface StateStore {
  getSettings(): Promise<Settings>;
  saveSettings(patch: SettingsPatch, expectedVersion: number): Promise<Settings>;
  /** In page order. */
  listSections(): Promise<Section[]>;
  /** Appended after the last section. */
  insertSection(input: SectionInput): Promise<Section>;
  updateSection(
    id: string,
    patch: SectionInput & { position: number },
    expectedVersion: number,
  ): Promise<Section>;
  /** Conflict while widgets are in it. */
  deleteSection(id: string, expectedVersion: number): Promise<void>;
  listWidgets(): Promise<Widget[]>;
  getWidget(id: string): Promise<Widget>;
  insertWidget(widget: NewWidget): Promise<Widget>;
  updateWidget(
    id: string,
    patch: { sectionId: string; definition: WidgetDefinition; grid: Grid },
    expectedVersion: number,
  ): Promise<Widget>;
  deleteWidget(id: string, expectedVersion: number): Promise<void>;
  /** Adds rows not already pending for the same (date, base, quote); returns how many. */
  addPendingPrices(rows: readonly PendingPrice[]): Promise<number>;
  pendingPrices(): Promise<PriceRow[]>;
  /** Removes pending rows by (date, base, quote), once they are in the journal. */
  deletePendingPrices(rows: readonly PriceRow[]): Promise<void>;
  listPriceSources(): Promise<PriceSourceConfig[]>;
  /** `expectedVersion` null creates the row: Conflict if one exists already. */
  savePriceSource(
    input: PriceSourceInput,
    expectedVersion: number | null,
  ): Promise<PriceSourceConfig>;
  deletePriceSource(commodity: string, expectedVersion: number): Promise<void>;
  recordSyncRun(run: SyncRun): Promise<void>;
  syncRuns(limit: number): Promise<SyncRun[]>;
  recordAssistRun(run: AssistRun): Promise<void>;
  /** Newest first. */
  assistRuns(limit: number): Promise<AssistRun[]>;
}
