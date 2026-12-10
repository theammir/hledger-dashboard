import { Hono } from "hono";
import { assistant } from "../../app/assist.ts";
import type { UseCases } from "../../app/use-cases.ts";
import { listWidgets } from "../../app/widgets.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";

export function dashboardRoutes(deps: Deps, app: UseCases) {
  return new Hono<HttpEnv>().get("/", async (c) =>
    c.json({
      settings: await app.settings.get(),
      sections: await app.sections.list(),
      widgets: await listWidgets(deps),
      revision: await deps.cache.revision(),
      span: await deps.cache.span(),
      currencies: (await deps.cache.commodities())
        .filter((x) => x.kind === "currency")
        .map((x) => x.symbol),
      assistant: assistant(deps),
    }),
  );
}
