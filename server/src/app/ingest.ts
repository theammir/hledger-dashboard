import { createHash } from "node:crypto";
import { buildAccountRows } from "../domain/accounts.ts";
import { compileRoles } from "../domain/roles.ts";
import { log } from "../platform/log.ts";
import type { CacheKey } from "../ports/cache.ts";
import type { Deps } from "../ports/deps.ts";
import type { PriceRow } from "../ports/ledger.ts";

type IngestDeps = Pick<Deps, "ledger" | "cache" | "repo" | "state" | "clock" | "accounts">;

/**
 * Digest of what the cache is built from besides the journal: rates run to today,
 * pending prices change them, and the account roles are copied into the cache.
 * A restart on a new day, a price fetch or an edited role config all rebuild it.
 */
function inputsDigest(today: string, pending: readonly PriceRow[], deps: IngestDeps): string {
  return createHash("sha256")
    .update(JSON.stringify({ today, pending, accounts: deps.accounts }))
    .digest("hex")
    .slice(0, 16);
}

/**
 * Brings the cache up to the working copy's revision (ADR 0014, step 2). Skipped
 * when the cache was built from the same revision and the same other inputs.
 *
 * Ingests run one at a time: a save, a sync and a price fetch can each start one,
 * and two overlapping rebuilds could finish in the wrong order and leave the cache
 * on an older revision. A queued ingest reads the key again once it runs, so it
 * is usually skipped.
 */
export function ingest(deps: IngestDeps): Promise<{ revision: string; skipped: boolean }> {
  // Caught: recovers — an ingest runs after the one before it, whether that one failed or not.
  const run = queue.then(
    () => ingestNow(deps),
    () => ingestNow(deps),
  );
  // Caught: recovers — keeps the queue going; `run` still rejects for the caller.
  queue = run.catch(() => undefined);
  return run;
}
let queue: Promise<unknown> = Promise.resolve();

async function ingestNow(deps: IngestDeps): Promise<{ revision: string; skipped: boolean }> {
  const started = performance.now();
  const revision = await deps.repo.head();
  const today = deps.clock.today();
  const pending = await deps.state.pendingPrices();
  const key: CacheKey = { revision, inputs: inputsDigest(today, pending, deps) };
  const current = await deps.cache.key();
  if (current?.revision === key.revision && current.inputs === key.inputs) {
    log.info({ event: "ingest.skipped", revision });
    return { revision, skipped: true };
  }
  const mainFile = deps.repo.mainFile();
  const [snapshot, journalPrices] = await Promise.all([
    deps.ledger.snapshot(mainFile),
    deps.ledger.prices(mainFile),
  ]);
  const commodities = snapshot.commodities.map((c) => c.symbol);
  const currencies = snapshot.commodities.filter((c) => c.kind === "currency").map((c) => c.symbol);
  const firstDate = snapshot.txns.map((t) => t.date).sort()[0] ?? today;
  const rates = await deps.ledger.rates(mainFile, {
    commodities,
    currencies,
    from: firstDate,
    to: today,
    extraPrices: pending,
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
    key,
    ingestedAt: deps.clock.now().toISOString(),
    txns: snapshot.txns,
    accounts: buildAccountRows(snapshot.accounts, compileRoles(deps.accounts)),
    commodities: snapshot.commodities,
    prices: [
      ...journalPrices.map((p) => ({ ...p, origin: "journal" as const })),
      ...pending.map((p) => ({ ...p, origin: "pending" as const })),
    ],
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
