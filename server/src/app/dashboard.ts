// UC1: what the dashboard page loads first: settings, sections, widgets, the
// journal's revision and span, the currencies to pick from, and whether the
// assistant is on.
import type { Deps } from "../ports/deps.ts";
import type { Assistant } from "./assist.ts";
import type { Sections } from "./sections.ts";
import type { SettingsUseCases } from "./settings.ts";
import type { Widgets } from "./widgets.ts";

export function createDashboard(
  deps: Pick<Deps, "cache"> & {
    settings: SettingsUseCases;
    sections: Sections;
    widgets: Widgets;
    assistant: Assistant | null;
  },
) {
  const { cache, settings, sections, widgets, assistant } = deps;

  async function load() {
    return {
      settings: await settings.get(),
      sections: await sections.list(),
      widgets: await widgets.list(),
      revision: await cache.revision(),
      span: await cache.span(),
      currencies: (await cache.commodities())
        .filter((x) => x.kind === "currency")
        .map((x) => x.symbol),
      assistant: assistant ? { model: assistant.model } : null,
    };
  }

  return { load };
}
export type Dashboard = ReturnType<typeof createDashboard>;
