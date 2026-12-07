import { Hono } from "hono";
import { hledgerVersion } from "./ledger/hledger.ts";

export function createApp() {
  const app = new Hono().basePath("/api");

  const routes = app.get("/health", async (c) => {
    try {
      return c.json({ ok: true, hledger: await hledgerVersion() });
    } catch (error) {
      return c.json({ ok: false, error: String(error) }, 503);
    }
  });

  return routes;
}

/** Route types, imported by the web client for a typed `hc` client. */
export type AppType = ReturnType<typeof createApp>;
