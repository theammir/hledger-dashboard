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
import type { Events } from "./ports/events.ts";
import type { SyncTrigger } from "./ports/jobs.ts";

/**
 * The HTTP app over the use cases (ADR 0028). Besides them, the routes get the
 * events to stream and the sync trigger, which the job runner owns.
 */
export function createApp(
  app: UseCases,
  options: { events: Events; sync: SyncTrigger; webhook?: WebhookConfig | null | undefined },
) {
  return createBaseApp()
    .get("/health", async (c) => c.json(await app.health.check()))
    .route("/dashboard", dashboardRoutes(app.dashboard))
    .route("/sections", sectionRoutes(app.sections, app.drafts))
    .route("/widgets", widgetRoutes(app.widgets))
    .route("/settings", settingsRoutes(app.settings))
    .route("/journal", journalRoutes(app.journal))
    .route("/sync", syncRoutes(app.sync, options.sync, options.webhook ?? null))
    .route("/prices", priceRoutes(app.prices))
    .route("/assist", assistRoutes(app.assistant))
    .route("/events", eventRoutes(options.events));
}

/** Route types, imported by the web client for a typed `hc` client. */
export type AppType = ReturnType<typeof createApp>;
