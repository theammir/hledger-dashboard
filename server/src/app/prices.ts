import { currentProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";
import { ingest } from "./ingest.ts";

/** UC7: fetch today's prices for every currency against the main one, then rebuild rates. */
export async function refreshPrices(
  deps: Pick<
    Deps,
    "ledger" | "repo" | "cache" | "state" | "clock" | "accounts" | "events" | "prices"
  >,
): Promise<{ added: number; revision: string }> {
  const main = (await deps.state.getSettings()).mainCurrency;
  const pairs = (await deps.cache.commodities())
    .filter((c) => c.kind === "currency" && c.symbol !== main)
    .map((c) => ({ base: c.symbol, quote: main }));
  const fetched = await deps.prices.fetch({ pairs, date: deps.clock.today() });
  const added = await deps.state.addPendingPrices(fetched);
  log.info({ event: "prices.fetched", pairs: pairs.length, fetched: fetched.length, added });
  const { revision } = await ingest(deps, { force: added > 0 });
  deps.events.publish({ type: "rates", revision, processId: currentProcess()?.processId ?? "" });
  return { added, revision };
}
