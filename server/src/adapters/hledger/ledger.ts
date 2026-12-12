import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { decimalString, multiplyDecimals } from "../../domain/amount.ts";
import { parsePriceLine } from "../../domain/prices-journal.ts";
import type {
  CommodityKind,
  Ledger,
  LedgerAccount,
  LedgerTxn,
  PriceRow,
  RateRow,
  TxnStatus,
} from "../../ports/ledger.ts";
import {
  type HAmount,
  type HBalanceReport,
  type HPeriodicReport,
  type HTransaction,
  parseHledgerJson,
} from "./json.ts";
import { runHledger } from "./run.ts";

const STATUS: Record<HTransaction["tstatus"], TxnStatus> = {
  Unmarked: "unmarked",
  Pending: "pending",
  Cleared: "cleared",
};

const amountString = (a: HAmount) =>
  decimalString(a.aquantity.decimalMantissa, a.aquantity.decimalPlaces);

function costOf(a: HAmount): { costCommodity: string | null; costAmount: string | null } {
  if (!a.acost) return { costCommodity: null, costAmount: null };
  const cost = a.acost.contents;
  const total =
    a.acost.tag === "TotalCost"
      ? amountString(cost)
      : multiplyDecimals(
          { mantissa: a.aquantity.decimalMantissa, places: a.aquantity.decimalPlaces },
          { mantissa: cost.aquantity.decimalMantissa, places: cost.aquantity.decimalPlaces },
        );
  return { costCommodity: cost.acommodity, costAmount: total };
}

/**
 * The main file by its real path. hledger names included files by their real path,
 * and paths are made relative to the main file's directory, so a journal reached
 * through a symlink (/tmp and the temp directory on macOS) would otherwise get
 * "../private/…" paths and error messages.
 */
// FEEDBACK(task3): with DATA_DIR under /tmp, only main.journal could be opened.
// See tasks/task3/ai/08-feedback-tmp-symlink.md
const realMain = (file: string) => realpath(file);

function toTxns(json: HTransaction[], root: string): LedgerTxn[] {
  return json.map((t) => ({
    id: t.tindex,
    date: t.tdate,
    date2: t.tdate2,
    status: STATUS[t.tstatus],
    code: t.tcode,
    description: t.tdescription,
    comment: t.tcomment.trim(),
    sourceFile: relative(root, t.tsourcepos[0]?.sourceName ?? ""),
    sourceLine: t.tsourcepos[0]?.sourceLine ?? 0,
    postings: t.tpostings.flatMap((p) =>
      p.pamount.map((a) => ({
        account: p.paccount,
        date: p.pdate ?? t.tdate,
        status: STATUS[p.pstatus],
        commodity: a.acommodity,
        amount: amountString(a),
        ...costOf(a),
        tags: p.ptags.map(([name, value]) => ({ name, value })),
      })),
    ),
  }));
}

function parseAccounts(text: string): LedgerAccount[] {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const match = /^(.*?)\s+;\s*type:\s*([A-Z])\s*$/.exec(line);
      return match
        ? { name: match[1] ?? line, type: match[2] ?? null }
        : { name: line.trim(), type: null };
    });
}

/**
 * A probe journal includes the real one and posts one unit of each commodity to
 * its own account (ADR 0006). Valuing those accounts gives daily rates; their
 * postings also inherit commodity tags, which is how `kind:` is read.
 */
async function withProbe<T>(
  mainFile: string,
  commodities: readonly string[],
  date: string,
  extraPrices: readonly PriceRow[],
  fn: (probeFile: string) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "hledger-probe-"));
  try {
    const prices = extraPrices
      .map((p) => `P ${p.date} "${p.base}" ${p.rate} "${p.quote}"`)
      .join("\n");
    await writeFile(join(dir, "pending-prices.journal"), `${prices}\n`);
    const postings = commodities
      .map((c, i) => `    (probe:c${i})   1 "${c.replaceAll('"', "")}"`)
      .join("\n");
    await writeFile(
      join(dir, "probe.journal"),
      `include ${mainFile}\ninclude pending-prices.journal\n\n${date} probe\n${postings}\n`,
    );
    return await fn(join(dir, "probe.journal"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function createHledgerLedger(options: { bin?: string | undefined } = {}): Ledger {
  const bin = options.bin ?? process.env.HLEDGER_BIN ?? "hledger";
  return {
    async version() {
      const out = await runHledger(bin, ["--version"]);
      return /hledger (\S+?),?\s/.exec(out)?.[1] ?? out.trim();
    },

    async check(given) {
      const mainFile = await realMain(given);
      await runHledger(bin, ["-f", mainFile, "check"], dirname(mainFile));
    },

    async files(given) {
      const mainFile = await realMain(given);
      const out = await runHledger(bin, ["-f", mainFile, "files"], dirname(mainFile));
      return out.split("\n").filter((line) => line.trim() !== "");
    },

    async prices(given) {
      const mainFile = await realMain(given);
      // `hledger prices` has no JSON output; its lines are P directives.
      const out = await runHledger(bin, ["-f", mainFile, "prices"], dirname(mainFile));
      return out.split("\n").flatMap((line) => {
        const record = parsePriceLine(line);
        return record ? [record] : [];
      });
    },

    async snapshot(given) {
      const mainFile = await realMain(given);
      const root = dirname(mainFile);
      const [printed, accounts, commodities] = await Promise.all([
        runHledger(bin, ["-f", mainFile, "print", "-O", "json"], root),
        runHledger(bin, ["-f", mainFile, "accounts", "--types"], root),
        runHledger(bin, ["-f", mainFile, "commodities"], root),
      ]);
      const symbols = commodities.split("\n").filter((s) => s.trim() !== "");
      // One probe run answers two questions per commodity: postings inherit its
      // tags (so `kind:` can be read), and a balance report applies its display
      // style (so `precision` can be read; `print` keeps each amount's own style).
      const { kinds, precisions } = await withProbe(
        mainFile,
        symbols,
        "1900-01-01",
        [],
        async (probe) => {
          const [printedProbe, balanced] = await Promise.all([
            runHledger(bin, ["-f", probe, "print", "acct:^probe:", "-O", "json"], root),
            runHledger(bin, ["-f", probe, "bal", "acct:^probe:", "-O", "json"], root),
          ]);
          const kinds = new Map<string, CommodityKind>();
          for (const posting of parseHledgerJson<HTransaction[]>(printedProbe)[0]?.tpostings ??
            []) {
            const symbol = symbols[Number(posting.paccount.slice("probe:c".length))];
            const kind = posting.ptags.find(([name]) => name === "kind")?.[1];
            if (symbol !== undefined) kinds.set(symbol, kind === "currency" ? "currency" : "asset");
          }
          const precisions = new Map<string, number>();
          for (const amount of parseHledgerJson<HBalanceReport>(balanced)[1]) {
            const precision = amount.astyle.asprecision;
            if (typeof precision === "number") precisions.set(amount.acommodity, precision);
          }
          return { kinds, precisions };
        },
      );
      return {
        txns: toTxns(parseHledgerJson<HTransaction[]>(printed), root),
        accounts: parseAccounts(accounts),
        commodities: symbols.map((symbol) => ({
          symbol,
          kind: kinds.get(symbol) ?? "asset",
          precision: precisions.get(symbol) ?? 2,
        })),
      };
    },

    async rates(given, request) {
      const mainFile = await realMain(given);
      const root = dirname(mainFile);
      const end = new Date(`${request.to}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() + 1);
      const endExclusive = end.toISOString().slice(0, 10);
      return withProbe(
        mainFile,
        request.commodities,
        request.from,
        request.extraPrices,
        async (probe) => {
          // One hledger run per currency; they are independent, so they run in parallel.
          const perCurrency = await Promise.all(
            request.currencies.map(async (currency) => {
              const rows: RateRow[] = [];
              const out = await runHledger(
                bin,
                [
                  "-f",
                  probe,
                  "bal",
                  "^probe:",
                  "-D",
                  "-H",
                  `--value=end,${currency}`,
                  "-b",
                  request.from,
                  "-e",
                  endExclusive,
                  "-O",
                  "json",
                ],
                root,
              );
              const report = parseHledgerJson<HPeriodicReport>(out);
              for (const row of report.prRows) {
                const commodity = request.commodities[Number(row.prrName.slice("probe:c".length))];
                if (commodity === undefined) continue;
                row.prrAmounts.forEach((amounts, i) => {
                  const valued = amounts.find((a) => a.acommodity === currency);
                  const date = report.prDates[i]?.[0].contents;
                  if (valued && date)
                    rows.push({ date, commodity, currency, rate: valued.aquantity.floatingPoint });
                });
              }
              return rows;
            }),
          );
          return perCurrency.flat();
        },
      );
    },
  };
}
