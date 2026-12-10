import type { UseCases } from "./app/use-cases.ts";
import { createBaseApp } from "./http/base.ts";
import { assistRoutes } from "./http/routes/assist.ts";
import { dashboardRoutes } from "./http/routes/dashboard.ts";
import { eventRoutes } from "./http/routes/events.ts";
import { journalRoutes } from "./http/routes/journal.ts";
import { priceRoutes } from "./http/routes/prices.ts";
import { sectionRoutes } from "./http/routes/sections.ts";
import { settingsRoutes } from "./http/routes/settings.ts";
import { syncRoutes, type WebhookConfig } from "./http/routes/sync.ts";
import { widgetRoutes } from "./http/routes/widgets.ts";
import type { Deps } from "./ports/deps.ts";

export function createApp(
  deps: Deps,
  app: UseCases,
  options: { webhook?: WebhookConfig | null } = {},
) {
  return createBaseApp()
    .get("/health", async (c) =>
      c.json({ ok: true as const, hledger: await deps.ledger.version() }),
    )
    .route("/dashboard", dashboardRoutes(app.dashboard))
    .route("/sections", sectionRoutes(app.sections, app.drafts))
    .route("/widgets", widgetRoutes(app.widgets))
    .route("/settings", settingsRoutes(app.settings))
    .route("/journal", journalRoutes(deps))
    .route("/sync", syncRoutes(deps, options.webhook ?? null))
    .route("/prices", priceRoutes(deps))
    .route("/assist", assistRoutes(app.assistant))
    .route("/events", eventRoutes(deps));
}

/** Route types, imported by the web client for a typed `hc` client. */
export type AppType = ReturnType<typeof createApp>;
