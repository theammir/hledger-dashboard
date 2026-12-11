import type { Deps } from "../ports/deps.ts";

/** The health check: the API is up and can run hledger, which every feature needs. */
export function createHealth(deps: Pick<Deps, "ledger">) {
  const { ledger } = deps;
  return { check: async () => ({ ok: true as const, hledger: await ledger.version() }) };
}
export type Health = ReturnType<typeof createHealth>;
