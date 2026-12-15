import { createHash } from "node:crypto";
import { buildAccountRows } from "../domain/accounts.ts";
import type { AccountsConfig } from "../domain/roles.ts";
import { compileRoles } from "../domain/roles.ts";
import { log } from "../platform/log.ts";
import type { CacheKey } from "../ports/cache.ts";
import type { Deps } from "../ports/deps.ts";
import type { PriceRow } from "../ports/ledger.ts";

/**
 * Digest of what the cache is built from besides the journal: rates run to today,
 * pending prices change them, and the account roles are copied into the cache.
 * A restart on a new day, a price fetch or an edited role config all rebuild it.
 */
function inputsDigest(
  today: string,
  pending: readonly PriceRow[],
  accounts: AccountsConfig,
): string {
  return createHash("sha256")
    .update(JSON.stringify({ today, pending, accounts }))
    .digest("hex")
    .slice(0, 16);
}

export function createIngest(
  deps: Pick<Deps, "ledger" | "rates" | "cache" | "repo" | "state" | "clock"> & {
    accounts: AccountsConfig;
  },
) {
  const { ledger, rates, cache, repo, state, clock, accounts } = deps;
  let queue: Promise<unknown> = Promise.resolve();

  /**
   * Brings the cache up to the working copy's revision (ADR 0014, step 2). Skipped
   * when the cache was built from the same revision and the same other inputs.
   *
   * Ingests run one at a time: a save, a sync and a price fetch can each start one,
   * and two overlapping rebuilds could finish in the wrong order and leave the cache
   * on an older revision. A queued ingest reads the key again once it runs, so it
   * is usually skipped.
   */
  function run(): Promise<{ revision: string; skipped: boolean }> {
    // Caught: recovers — an ingest runs after the one before it, whether that one failed or not.
    const next = queue.then(
      () => ingestNow(),
      () => ingestNow(),
    );
    // Caught: recovers — keeps the queue going; `next` still rejects for the caller.
    queue = next.catch(() => undefined);
    return next;
  }

  async function ingestNow(): Promise<{ revision: string; skipped: boolean }> {
    const started = performance.now();
    const revision = await repo.head();
    const today = clock.today();
    const pending = await state.pendingPrices();
    const key: CacheKey = { revision, inputs: inputsDigest(today, pending, accounts) };
    const current = await cache.key();
    if (current?.revision === key.revision && current.inputs === key.inputs) {
      log.info({ event: "ingest.skipped", revision });
      return { revision, skipped: true };
    }
    const mainFile = repo.mainFile();
    const stage = performance.now();
    const [snapshot, journalPrices] = await Promise.all([
      ledger.snapshot(mainFile),
      ledger.prices(mainFile),
    ]);
    const readMs = performance.now() - stage;
    const commodities = snapshot.commodities.map((c) => c.symbol);
    const currencies = snapshot.commodities
      .filter((c) => c.kind === "currency")
      .map((c) => c.symbol);
    const firstDate = snapshot.txns.map((t) => t.date).sort()[0] ?? today;
    const ratesStage = performance.now();
    // Pending prices come after the journal's: on the same day, hledger uses the
    // one it read last.
    const update = await rates.update({
      prices: [...journalPrices, ...pending],
      commodities,
      currencies,
      from: firstDate,
      to: today,
      previous: await cache.rateBasis(),
    });
    const ratesMs = performance.now() - ratesStage;

    const replaceStage = performance.now();
    await cache.replace({
      key,
      ingestedAt: clock.now().toISOString(),
      txns: snapshot.txns,
      accounts: buildAccountRows(snapshot.accounts, compileRoles(accounts)),
      commodities: snapshot.commodities,
      prices: [
        ...journalPrices.map((p) => ({ ...p, origin: "journal" as const })),
        ...pending.map((p) => ({ ...p, origin: "pending" as const })),
      ],
      rates: update,
    });
    const replaceMs = performance.now() - replaceStage;

    const valued = new Set((await cache.valuedPairs()).map((p) => `${p.commodity}|${p.currency}`));
    const used = new Set(snapshot.txns.flatMap((t) => t.postings.map((p) => p.commodity)));
    for (const commodity of used) {
      for (const currency of currencies) {
        if (!valued.has(`${commodity}|${currency}`)) {
          log.warn({ event: "ingest.rate_missing", commodity, currency });
        }
      }
    }
    // Where an ingest spends its time, for the measurements of task 5 (LOG_LEVEL=debug).
    log.debug({
      event: "ingest.stages",
      readMs: Math.round(readMs),
      ratesMs: Math.round(ratesMs),
      replaceMs: Math.round(replaceMs),
    });
    log.info({
      event: "ingest.done",
      revision,
      txns: snapshot.txns.length,
      rates: update.rows.length,
      ratesKeptBefore: update.keep?.before ?? null,
      ms: Math.round(performance.now() - started),
    });
    return { revision, skipped: false };
  }

  return { run };
}
export type Ingest = ReturnType<typeof createIngest>;
