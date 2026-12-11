// Stage A state: lives for the life of the process (tasks/task2/spec.md, Scope).
import { randomUUIDv7 } from "node:crypto";
import { ConflictError, NotFoundError } from "../../domain/errors.ts";
import { DEFAULT_PRICES_FILE } from "../../domain/prices-journal.ts";
import type { Section, Widget } from "../../domain/widget.ts";
import type { Clock } from "../../ports/clock.ts";
import type { PriceRow } from "../../ports/ledger.ts";
import type {
  AssistRun,
  PriceSourceConfig,
  Settings,
  StateStore,
  SyncRun,
} from "../../ports/state.ts";

export function createMemoryState(options: { clock: Clock; defaultCurrency: string }): StateStore {
  let settings: Settings = {
    mainCurrency: options.defaultCurrency,
    pricesFile: DEFAULT_PRICES_FILE,
    version: 1,
  };
  const widgets = new Map<string, Widget>();
  const sections = new Map<string, Section>();
  const pending = new Map<string, PriceRow>();
  const sources = new Map<string, PriceSourceConfig>();
  const runs: SyncRun[] = [];
  const assistRuns: AssistRun[] = [];
  const now = () => options.clock.now().toISOString();
  const priceKey = (row: PriceRow) => `${row.date}|${row.base}|${row.quote}`;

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
  const existingSection = (id: string, expected: number): Section => {
    const section = sections.get(id);
    if (!section) throw new NotFoundError(`Section ${id} does not exist`);
    if (section.version !== expected) {
      throw new ConflictError(`Section "${section.title}" changed since version ${expected}`, {
        version: section.version,
      });
    }
    return section;
  };

  return {
    getSettings: async () => settings,
    saveSettings: async (patch, expectedVersion) => {
      if (settings.version !== expectedVersion) {
        throw new ConflictError("Settings changed since you loaded them", {
          version: settings.version,
        });
      }
      settings = { ...settings, ...patch, version: settings.version + 1 };
      return settings;
    },
    listSections: async () => [...sections.values()].sort((a, b) => a.position - b.position),
    insertSection: async (input) => {
      const last = Math.max(0, ...[...sections.values()].map((s) => s.position));
      const section: Section = {
        ...input,
        id: randomUUIDv7(),
        position: last + 1,
        version: 1,
        updatedAt: now(),
      };
      sections.set(section.id, section);
      return section;
    },
    updateSection: async (id, patch, expectedVersion) => {
      const section = existingSection(id, expectedVersion);
      const next: Section = {
        ...section,
        ...patch,
        version: section.version + 1,
        updatedAt: now(),
      };
      sections.set(id, next);
      return next;
    },
    deleteSection: async (id, expectedVersion) => {
      const section = existingSection(id, expectedVersion);
      if ([...widgets.values()].some((w) => w.sectionId === id)) {
        throw new ConflictError(`Section "${section.title}" still has widgets`, {
          version: section.version,
        });
      }
      sections.delete(id);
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
        const key = priceKey(row);
        if (!pending.has(key)) {
          pending.set(key, { date: row.date, base: row.base, quote: row.quote, rate: row.rate });
          added++;
        }
      }
      return added;
    },
    pendingPrices: async () =>
      [...pending.values()].sort((a, b) => (priceKey(a) < priceKey(b) ? -1 : 1)),
    deletePendingPrices: async (rows) => {
      for (const row of rows) pending.delete(priceKey(row));
    },
    listPriceSources: async () =>
      [...sources.values()].sort((a, b) => (a.commodity < b.commodity ? -1 : 1)),
    savePriceSource: async (input, expectedVersion) => {
      const current = sources.get(input.commodity);
      if ((current?.version ?? null) !== expectedVersion) {
        throw current
          ? new ConflictError(`The source of ${input.commodity} changed`, {
              version: current.version,
            })
          : new NotFoundError(`${input.commodity} has no price source`);
      }
      const saved = { ...input, version: (current?.version ?? 0) + 1, updatedAt: now() };
      sources.set(input.commodity, saved);
      return saved;
    },
    deletePriceSource: async (commodity, expectedVersion) => {
      const current = sources.get(commodity);
      if (!current) throw new NotFoundError(`${commodity} has no price source`);
      if (current.version !== expectedVersion) {
        throw new ConflictError(`The source of ${commodity} changed`, { version: current.version });
      }
      sources.delete(commodity);
    },
    recordSyncRun: async (run) => {
      runs.unshift(run);
      runs.splice(50);
    },
    syncRuns: async (limit) => runs.slice(0, limit),
    recordAssistRun: async (run) => {
      assistRuns.unshift(run);
    },
    assistRuns: async (limit) => assistRuns.slice(0, limit),
  };
}
