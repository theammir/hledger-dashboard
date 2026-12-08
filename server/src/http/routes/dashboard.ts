import { Hono } from "hono";
import { assistant } from "../../app/assist.ts";
import { listSections } from "../../app/sections.ts";
import { getSettings } from "../../app/settings.ts";
import { listWidgets } from "../../app/widgets.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";

export function dashboardRoutes(deps: Deps) {
  return new Hono<HttpEnv>().get("/", async (c) =>
    c.json({
      settings: await getSettings(deps),
      sections: await listSections(deps),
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
