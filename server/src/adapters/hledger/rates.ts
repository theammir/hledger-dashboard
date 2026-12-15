import { createRates } from "@hledger-dashboard/rates";
import type { Rates } from "../../ports/rates.ts";
import { runHledger } from "./run.ts";

/**
 * The rates library (ADR 0035) over the hledger binary. `concurrency` caps the
 * hledger runs at once: one per CPU, since each is CPU-bound.
 */
export function createHledgerRates(options: {
  concurrency: number;
  bin?: string | undefined;
}): Rates {
  const bin = options.bin ?? process.env.HLEDGER_BIN ?? "hledger";
  return createRates({
    hledger: (args, input) => runHledger(bin, args, undefined, input),
    concurrency: options.concurrency,
  });
}
