import { createBaseApp } from "./http/base.ts";
import { hledgerVersion } from "./ledger/hledger.ts";

export function createApp() {
  return createBaseApp().get("/health", async (c) =>
    c.json({ ok: true as const, hledger: await hledgerVersion() }),
  );
}

/** Route types, imported by the web client for a typed `hc` client. */
export type AppType = ReturnType<typeof createApp>;
