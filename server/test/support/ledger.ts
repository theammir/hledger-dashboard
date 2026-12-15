// One hledger-backed Ledger for the whole test run. Most tests build their deps
// from the same test journal, and running hledger for it (snapshot and daily
// rates) is most of their time. Results are memoised by the journal's content,
// so a test that edits its copy of the journal still gets fresh hledger output.
// The memo is per process: `pnpm test` runs all files in one process
// (--test-isolation=none) so it is shared across them.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHledgerLedger } from "../../src/adapters/hledger/ledger.ts";
import { createHledgerRates } from "../../src/adapters/hledger/rates.ts";
import type { Ledger } from "../../src/ports/ledger.ts";
import type { Rates, RatesUpdate } from "../../src/ports/rates.ts";

function contentKey(mainFile: string, request: unknown): string {
  const root = dirname(mainFile);
  const hash = createHash("sha256");
  for (const name of readdirSync(root, { recursive: true }).map(String).sort()) {
    hash.update(name).update("\0");
    if (name.endsWith(".journal")) hash.update(readFileSync(join(root, name)));
  }
  return hash.update(JSON.stringify(request) ?? "").digest("hex");
}

function memoised<A extends unknown[], R>(
  fn: (mainFile: string, ...rest: A) => Promise<R>,
): (mainFile: string, ...rest: A) => Promise<R> {
  const results = new Map<string, Promise<R>>();
  return (mainFile, ...rest) => {
    const key = contentKey(mainFile, rest);
    let result = results.get(key);
    if (!result) {
      result = fn(mainFile, ...rest);
      results.set(key, result);
      result.catch(() => results.delete(key));
    }
    return result;
  };
}

const real = createHledgerLedger();

export const sharedLedger: Ledger = {
  version: () => real.version(),
  check: (mainFile) => real.check(mainFile),
  files: (mainFile) => real.files(mainFile),
  snapshot: memoised((mainFile) => real.snapshot(mainFile)),
  prices: memoised((mainFile) => real.prices(mainFile)),
};

const realRates = createHledgerRates({ concurrency: 4 });
const updates = new Map<string, Promise<RatesUpdate>>();

/** The rates library over hledger, memoised by the whole request (prices included). */
export const sharedRates: Rates = {
  update(request) {
    const key = JSON.stringify(request);
    let result = updates.get(key);
    if (!result) {
      result = realRates.update(request);
      updates.set(key, result);
      result.catch(() => updates.delete(key));
    }
    return result;
  },
};
