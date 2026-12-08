// Stage A state: lives for the life of the process (tasks/task2/spec.md, Scope).
import { randomUUIDv7 } from "node:crypto";
import { ConflictError, NotFoundError } from "../../domain/errors.ts";
import type { Widget } from "../../domain/widget.ts";
import type { Clock } from "../../ports/clock.ts";
import type { PriceRow } from "../../ports/ledger.ts";
import type { Settings, StateStore, SyncRun } from "../../ports/state.ts";

export function createMemoryState(options: { clock: Clock; defaultCurrency: string }): StateStore {
  let settings: Settings = { mainCurrency: options.defaultCurrency, version: 1 };
  const widgets = new Map<string, Widget>();
  const pending = new Map<string, PriceRow>();
  const runs: SyncRun[] = [];
  const now = () => options.clock.now().toISOString();

  const existing = (id: string): Widget => {
    const widget = widgets.get(id);
    if (!widget) throw new NotFoundError(`Widget ${id} does not exist`);
    return widget;
  };
  const expectVersion = (widget: Widget, expected: number) => {
    if (widget.version !== expected) {
      throw new ConflictError(
        `Widget "${widget.definition.title}" changed since version ${expected}`,
        {
          version: widget.version,
        },
      );
    }
  };

  return {
    getSettings: async () => settings,
    saveSettings: async (next, expectedVersion) => {
      if (settings.version !== expectedVersion) {
        throw new ConflictError("Settings changed since you loaded them", {
          version: settings.version,
        });
      }
      settings = { ...next, version: settings.version + 1 };
      return settings;
    },
    listWidgets: async () => [...widgets.values()],
    getWidget: async (id) => existing(id),
    insertWidget: async (input) => {
      const widget: Widget = { ...input, id: randomUUIDv7(), version: 1, updatedAt: now() };
      widgets.set(widget.id, widget);
      return widget;
    },
    updateWidget: async (id, patch, expectedVersion) => {
      const widget = existing(id);
      expectVersion(widget, expectedVersion);
      const next: Widget = { ...widget, ...patch, version: widget.version + 1, updatedAt: now() };
      widgets.set(id, next);
      return next;
    },
    deleteWidget: async (id, expectedVersion) => {
      expectVersion(existing(id), expectedVersion);
      widgets.delete(id);
    },
    addPendingPrices: async (rows) => {
      let added = 0;
      for (const row of rows) {
        const key = `${row.date}|${row.base}|${row.quote}`;
        if (!pending.has(key)) {
          pending.set(key, row);
          added++;
        }
      }
      return added;
    },
    pendingPrices: async () => [...pending.values()],
    recordSyncRun: async (run) => {
      runs.unshift(run);
      runs.splice(50);
    },
    syncRuns: async (limit) => runs.slice(0, limit),
  };
}
