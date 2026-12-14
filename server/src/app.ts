import type { UseCases } from "./app/use-cases.ts";
import { UnavailableError } from "./domain/errors.ts";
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
import type { Readiness, SyncTrigger } from "./ports/jobs.ts";

/**
 * The HTTP app over the use cases (ADR 0028). Besides them, the routes get the
 * events to stream, the sync trigger, which the job runner owns, and start-up's
 * readiness (ADR 0034).
 */
export function createApp(
  app: UseCases,
  options: {
    events: Events;
    sync: SyncTrigger;
    readiness: Readiness;
    webhook?: WebhookConfig | null | undefined;
  },
) {
  return (
    createBaseApp()
      .get("/health", async (c) => c.json(await app.health.check()))
      .get("/ready", (c) => {
        const snapshot = options.readiness.snapshot();
        return c.json(snapshot, snapshot.ready ? 200 : 503);
      })
      // The server listens before the first ingest is done (ADR 0034), so a slow
      // ingest cannot hold the start past a timeout. Until then every other route
      // answers 503: a request must not read a half-built cache or start a sync while
      // the ingest still writes it.
      .use(async (_c, next) => {
        if (!options.readiness.snapshot().ready) {
          throw new UnavailableError("The server is starting; try again in a few seconds");
        }
        await next();
      })
      .route("/dashboard", dashboardRoutes(app.dashboard))
      .route("/sections", sectionRoutes(app.sections, app.drafts))
      .route("/widgets", widgetRoutes(app.widgets))
      .route("/settings", settingsRoutes(app.settings))
      .route("/journal", journalRoutes(app.journal))
      .route("/sync", syncRoutes(app.sync, options.sync, options.webhook ?? null))
      .route("/prices", priceRoutes(app.prices))
      .route("/assist", assistRoutes(app.assistant))
      .route("/events", eventRoutes(options.events))
  );
}

/** Route types, imported by the web client for a typed `hc` client. */
export type AppType = ReturnType<typeof createApp>;
