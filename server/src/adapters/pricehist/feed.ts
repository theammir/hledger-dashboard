// Prices from pricehist (ADR 0008). Rates are kept as the text pricehist prints,
// so they reach the prices journal exactly as fetched.
import { execFile } from "node:child_process";
import { z } from "zod";
import { UnavailableError } from "../../domain/errors.ts";
import type { PriceFeed } from "../../ports/prices.ts";

const Rows = z.array(z.object({ date: z.string(), amount: z.string() }));

function run(
  bin: string,
  args: string[],
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error && (error as NodeJS.ErrnoException).code === "ENOENT") {
        reject(new UnavailableError(`pricehist binary "${bin}" was not found`));
        return;
      }
      resolve({ ok: !error, stdout, stderr });
    });
  });
}

/** pricehist's own message, without its log-level prefix. */
const message = (stderr: string) =>
  stderr
    .trim()
    .split("\n")
    .filter((line) => !line.startsWith("usage:"))
    .map((line) => line.replace(/^(CRITICAL|ERROR|WARNING) /, "").replace(/^pricehist fetch: /, ""))
    .join(" ");

export function createPricehistFeed(options: { bin?: string | undefined } = {}): PriceFeed {
  const bin = options.bin ?? process.env.PRICEHIST_BIN ?? "pricehist";
  let sources: Promise<string[]> | null = null;
  return {
    sources() {
      sources ??= run(bin, ["sources"]).then((out) =>
        out.stdout
          .split("\n")
          .map((line) => line.split(/\s+/)[0] ?? "")
          .filter((id) => id !== ""),
      );
      return sources;
    },

    async fetch(query) {
      const out = await run(bin, [
        "fetch",
        query.source,
        query.ticker,
        "--start",
        query.from,
        "--end",
        query.to,
        "--output",
        "json",
      ]);
      if (!out.ok) {
        const text = message(out.stderr);
        // Yahoo answers a range without trading days this way.
        if (/No data for the given interval/i.test(text)) return { ok: true, rows: [] };
        return { ok: false, message: text || "pricehist failed without a message" };
      }
      const parsed = Rows.safeParse(JSON.parse(out.stdout || "[]"));
      if (!parsed.success) return { ok: false, message: "pricehist printed unexpected JSON" };
      return {
        ok: true,
        rows: parsed.data
          .filter((row) => row.date >= query.from && row.date <= query.to)
          .map((row) => ({
            date: row.date,
            base: query.base,
            quote: query.quote,
            rate: row.amount,
          })),
      };
    },
  };
}
