import { buildAccountRows } from "../domain/accounts.ts";
import { compileRoles } from "../domain/roles.ts";
import { log } from "../platform/log.ts";
import type { Deps } from "../ports/deps.ts";

type IngestDeps = Pick<Deps, "ledger" | "cache" | "repo" | "state" | "clock" | "accounts">;

/**
 * Brings the cache up to the working copy's revision (ADR 0014, step 2).
 * Keyed by revision: the same revision is skipped unless forced, which UC7 does
 * because new pending prices change the rates but not the revision.
 */
export async function ingest(
  deps: IngestDeps,
  options: { force?: boolean | undefined } = {},
): Promise<{ revision: string; skipped: boolean }> {
  const started = performance.now();
  const revision = await deps.repo.head();
  if (!options.force && (await deps.cache.revision()) === revision) {
    log.info({ event: "ingest.skipped", revision });
    return { revision, skipped: true };
  }
  const mainFile = deps.repo.mainFile();
  const snapshot = await deps.ledger.snapshot(mainFile);
  const commodities = snapshot.commodities.map((c) => c.symbol);
  const currencies = snapshot.commodities.filter((c) => c.kind === "currency").map((c) => c.symbol);
  const firstDate = snapshot.txns.map((t) => t.date).sort()[0] ?? deps.clock.today();
  const rates = await deps.ledger.rates(mainFile, {
    commodities,
    currencies,
    from: firstDate,
    to: deps.clock.today(),
    extraPrices: await deps.state.pendingPrices(),
  });

  const valued = new Set(rates.map((r) => `${r.commodity}|${r.currency}`));
  const used = new Set(snapshot.txns.flatMap((t) => t.postings.map((p) => p.commodity)));
  for (const commodity of used) {
    for (const currency of currencies) {
      if (!valued.has(`${commodity}|${currency}`)) {
        log.warn({ event: "ingest.rate_missing", commodity, currency });
      }
    }
  }

  await deps.cache.replace({
    revision,
    ingestedAt: deps.clock.now().toISOString(),
    txns: snapshot.txns,
    accounts: buildAccountRows(snapshot.accounts, compileRoles(deps.accounts)),
    commodities: snapshot.commodities,
    rates,
  });
  log.info({
    event: "ingest.done",
    revision,
    txns: snapshot.txns.length,
    rates: rates.length,
    ms: Math.round(performance.now() - started),
  });
  return { revision, skipped: false };
}
