// Fetches the large journal's prices from Yahoo through pricehist, once per
// commodity, into perf/.cache/prices/<SYMBOL>.json (not in git). A commodity whose
// file exists is skipped, so the generator and every later run work offline.
//
// Requests run one after another with no pause between them; each one's time and
// outcome is printed and kept in the file, which is how a rate limit would show.
// `--type close`, not pricehist's default adjclose: adjusted closes change after
// every dividend, so a second fetch would give other numbers.
//
// Run: node perf/journal/prices.ts [--force]
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { PRICES_DIR } from "../paths.ts";
import { COMMODITIES, FIRST_DAY, LAST_DAY } from "./commodities.ts";

const exec = promisify(execFile);
const force = process.argv.includes("--force");

export interface PriceFile {
  symbol: string;
  ticker: string;
  quote: string;
  from: string;
  to: string;
  fetchedAt: string;
  ms: number;
  rows: Array<{ date: string; amount: string }>;
}

mkdirSync(PRICES_DIR, { recursive: true });
let failed = 0;
for (const c of COMMODITIES) {
  if (!c.ticker || !c.quote) continue;
  const file = join(PRICES_DIR, `${c.symbol}.json`);
  if (existsSync(file) && !force) {
    console.log(`${c.symbol.padEnd(5)} cached`);
    continue;
  }
  const started = performance.now();
  // Caught: reports — one failed ticker is printed and counted; the others still run.
  try {
    const { stdout } = await exec(
      "pricehist",
      [
        "fetch",
        "yahoo",
        c.ticker,
        "--type",
        "close",
        "--start",
        FIRST_DAY,
        "--end",
        LAST_DAY,
        "--output",
        "json",
      ],
      { maxBuffer: 64 * 1024 * 1024 },
    );
    const ms = Math.round(performance.now() - started);
    const rows = (JSON.parse(stdout) as Array<{ date: string; amount: string }>).map(
      ({ date, amount }) => ({ date, amount }),
    );
    const data: PriceFile = {
      symbol: c.symbol,
      ticker: c.ticker,
      quote: c.quote,
      from: FIRST_DAY,
      to: LAST_DAY,
      fetchedAt: new Date().toISOString(),
      ms,
      rows,
    };
    writeFileSync(file, `${JSON.stringify(data, null, 1)}\n`);
    console.log(`${c.symbol.padEnd(5)} ${String(rows.length).padStart(5)} rows  ${ms} ms`);
  } catch (error) {
    failed++;
    const ms = Math.round(performance.now() - started);
    const stderr = String((error as { stderr?: unknown }).stderr ?? error).trim();
    console.log(`${c.symbol.padEnd(5)} FAILED after ${ms} ms: ${stderr.split("\n").at(-1)}`);
  }
}
if (failed > 0) {
  console.log(`${failed} ticker(s) failed; run again to retry only those.`);
  process.exitCode = 1;
}
