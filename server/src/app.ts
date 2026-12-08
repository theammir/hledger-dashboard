import { createHledgerLedger } from "./adapters/hledger/ledger.ts";
import { createBaseApp } from "./http/base.ts";

const ledger = createHledgerLedger();

export function createApp() {
  return createBaseApp().get("/health", async (c) =>
    c.json({ ok: true as const, hledger: await ledger.version() }),
  );
}

/** Route types, imported by the web client for a typed `hc` client. */
export type AppType = ReturnType<typeof createApp>;
