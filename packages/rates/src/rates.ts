import type { Rates, RatesDeps, RatesRequest, RatesUpdate } from "./contract.ts";
import { type Job, nextDay, plan } from "./plan.ts";
import { parseReport, priceLines, probeJournal, valueArgs } from "./probe.ts";

/**
 * Runs `fn` over `items`, at most `limit` at a time, keeping the order of results.
 * After the first failure no new item starts; the ones already running finish.
 */
async function pool<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>) {
  const results: R[] = [];
  let next = 0;
  let failed = false;
  async function worker() {
    while (!failed && next < items.length) {
      const index = next++;
      const item = items[index] as T;
      // Caught: rethrows — stops the other workers from starting new runs.
      try {
        results[index] = await fn(item);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Daily rates of every commodity in every currency, computed by hledger (ADR 0006)
 * and only for the days whose prices changed since `request.previous` (ADR 0036).
 */
export function createRates(deps: RatesDeps): Rates {
  const limit = Math.max(1, Math.floor(deps.concurrency));
  return {
    async update(request: RatesRequest): Promise<RatesUpdate> {
      const { keep, jobs, basis } = plan(request);
      const prices = priceLines(request.prices);
      const end = nextDay(request.to);
      const run = async (job: Job) => {
        // The probe's posting is dated `from` even when the run starts later: with
        // -H the unit is already in the balance on the run's first day.
        const journal = probeJournal(prices, job.commodities, request.from);
        const csv = await deps.hledger(valueArgs(job.currency, job.from, end), journal);
        return parseReport(csv, job.currency, job.commodities);
      };
      const reports = await pool(jobs, limit, run);
      return { keep, rows: reports.flat(), basis };
    },
  };
}
