// Price sources and fetching (ADR 0008, amended by ADR 0017).
import { NotFoundError, ValidationError } from "../domain/errors.ts";
import { addDays } from "../domain/period.ts";
import { foreignLine, mergePrices } from "../domain/prices-journal.ts";
import { currentProcess } from "../platform/context.ts";
import { log } from "../platform/log.ts";
import type { CommodityUsage } from "../ports/cache.ts";
import type { Deps } from "../ports/deps.ts";
import type { CommodityKind, CommodityRow, PriceRow } from "../ports/ledger.ts";
import type { FileChange } from "../ports/repo.ts";
import type { PendingPrice, PriceSourceConfig, PriceSourceInput } from "../ports/state.ts";
import { knownFiles } from "./files.ts";
import { ingest } from "./ingest.ts";

type PricesDeps = Pick<
  Deps,
  "ledger" | "repo" | "cache" | "state" | "clock" | "accounts" | "events" | "prices"
>;

/** A commodity the author prices by hand: never fetched, no longer suggested. */
export const MANUAL = "manual";
/** Days fetched by Test, and the history of a commodity that has no postings yet. */
const RECENT_DAYS = 7;

export interface PriceSuggestion {
  source: string;
  quote: string;
  ticker: string;
}

export interface CommodityPrices {
  commodity: string;
  kind: CommodityKind;
  config: PriceSourceConfig | null;
  /** Commodities whose source quotes them in this one, so it needs no source itself. */
  quoteOf: string[];
  /** The newest known price of the configured pair, or of any pair when none is set. */
  latest: { quote: string; date: string } | null;
  suggestion: PriceSuggestion | null;
}

type Latest = Array<{ base: string; quote: string; date: string }>;

/**
 * The quote is the commodity of its latest P record, else the commodity it is
 * bought with, else the main currency. Yahoo names a currency pair
 * `<BASE><QUOTE>=X` and an asset by its symbol (ADR 0017).
 */
export function suggestSource(
  commodity: CommodityRow,
  latest: Latest,
  usage: CommodityUsage | undefined,
  mainCurrency: string,
): PriceSuggestion {
  const newest = latest
    .filter((l) => l.base === commodity.symbol)
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  let quote = newest?.quote ?? usage?.boughtWith ?? mainCurrency;
  if (quote === commodity.symbol) quote = mainCurrency;
  const ticker = commodity.kind === "currency" ? `${commodity.symbol}${quote}=X` : commodity.symbol;
  return { source: "yahoo", quote, ticker };
}

export async function priceOverview(deps: PricesDeps) {
  const [settings, commodities, configs, latest, usage, sources, files, pending] =
    await Promise.all([
      deps.state.getSettings(),
      deps.cache.commodities(),
      deps.state.listPriceSources(),
      deps.cache.latestPrices(),
      deps.cache.commodityUsage(),
      deps.prices.sources(),
      knownFiles(deps),
      deps.state.pendingPrices(),
    ]);
  const rows: CommodityPrices[] = commodities
    .filter((c) => c.symbol !== settings.mainCurrency)
    .map((c) => {
      const config = configs.find((s) => s.commodity === c.symbol) ?? null;
      const quoteOf = configs
        .filter((s) => s.quote === c.symbol && s.source !== MANUAL)
        .map((s) => s.commodity);
      const pairs = latest
        .filter((l) => l.base === c.symbol && (!config?.quote || l.quote === config.quote))
        .sort((a, b) => (a.date < b.date ? 1 : -1));
      const newest = pairs[0];
      return {
        commodity: c.symbol,
        kind: c.kind,
        config,
        quoteOf,
        latest: newest ? { quote: newest.quote, date: newest.date } : null,
        suggestion:
          config || quoteOf.length > 0
            ? null
            : suggestSource(
                c,
                latest,
                usage.find((u) => u.commodity === c.symbol),
                settings.mainCurrency,
              ),
      };
    });
  return {
    mainCurrency: settings.mainCurrency,
    pricesFile: settings.pricesFile,
    pricesFileIncluded: files.includes(settings.pricesFile),
    settingsVersion: settings.version,
    pending: pending.length,
    sources,
    commodities: rows,
  };
}

async function validate(
  deps: Pick<Deps, "cache" | "prices">,
  input: PriceSourceInput,
): Promise<PriceSourceInput> {
  const commodities = (await deps.cache.commodities()).map((c) => c.symbol);
  if (!commodities.includes(input.commodity)) {
    throw new NotFoundError(`${input.commodity} is not a commodity in the journal`);
  }
  if (input.source === MANUAL) return { ...input, quote: null, ticker: null };
  const errors = [];
  if (!(await deps.prices.sources()).includes(input.source)) {
    errors.push({ path: "source", message: "not a pricehist source" });
  }
  if (!input.quote || !commodities.includes(input.quote)) {
    errors.push({ path: "quote", message: "pick a commodity from the journal" });
  } else if (input.quote === input.commodity) {
    errors.push({ path: "quote", message: "a commodity cannot be priced in itself" });
  }
  if (!input.ticker?.trim()) errors.push({ path: "ticker", message: "required" });
  if (errors.length > 0) throw new ValidationError("The price source is incomplete", errors);
  return { ...input, ticker: input.ticker?.trim() ?? null };
}

/** Runs pricehist for the last days, so the author sees rows before saving. */
export async function testPriceSource(deps: PricesDeps, input: PriceSourceInput) {
  const source = await validate(deps, input);
  if (source.source === MANUAL || !source.quote || !source.ticker) return { rows: [] };
  const today = deps.clock.today();
  const result = await deps.prices.fetch({
    source: source.source,
    ticker: source.ticker,
    base: source.commodity,
    quote: source.quote,
    from: addDays(today, -RECENT_DAYS),
    to: today,
  });
  if (!result.ok) {
    throw new ValidationError(result.message, [{ path: "ticker", message: result.message }]);
  }
  return { rows: result.rows };
}

/** Saves a source and fetches its prices right away (ADR 0017). */
export async function savePriceSource(
  deps: PricesDeps,
  input: PriceSourceInput,
  expectedVersion: number | null,
) {
  const config = await deps.state.savePriceSource(await validate(deps, input), expectedVersion);
  log.info({ event: "prices.source_saved", commodity: config.commodity, source: config.source });
  if (config.source === MANUAL) return { config, added: 0, failed: [] };
  const { added, failed } = await refreshPrices(deps, { only: config.commodity });
  return { config, added, failed };
}

export async function deletePriceSource(
  deps: Pick<Deps, "state">,
  commodity: string,
  expectedVersion: number,
) {
  await deps.state.deletePriceSource(commodity, expectedVersion);
}

/**
 * UC7: for each source, fetch from the day after the latest known price of the
 * pair (journal or pending) to today; a pair without prices starts at the
 * commodity's first posting. New rows become pending prices and rates are rebuilt.
 * One failing source does not stop the others.
 */
export async function refreshPrices(
  deps: PricesDeps,
  options: { only?: string } = {},
): Promise<{
  added: number;
  failed: Array<{ commodity: string; message: string }>;
  revision: string;
}> {
  const today = deps.clock.today();
  const [configs, latest, usage] = await Promise.all([
    deps.state.listPriceSources(),
    deps.cache.latestPrices(),
    deps.cache.commodityUsage(),
  ]);
  const rows: PendingPrice[] = [];
  const failed: Array<{ commodity: string; message: string }> = [];
  for (const config of configs) {
    if (options.only && config.commodity !== options.only) continue;
    if (config.source === MANUAL || !config.quote || !config.ticker) continue;
    const last = latest.find((l) => l.base === config.commodity && l.quote === config.quote);
    const first = usage.find((u) => u.commodity === config.commodity)?.firstDate;
    const from = last ? addDays(last.date, 1) : (first ?? addDays(today, -RECENT_DAYS));
    if (from > today) continue;
    // One source at a time: a slow or rate-limited source should not be hammered.
    const result = await deps.prices.fetch({
      source: config.source,
      ticker: config.ticker,
      base: config.commodity,
      quote: config.quote,
      from,
      to: today,
    });
    if (!result.ok) {
      failed.push({ commodity: config.commodity, message: result.message });
      log.warn({
        event: "prices.fetch_failed",
        commodity: config.commodity,
        reason: result.message,
      });
      continue;
    }
    rows.push(...result.rows.map((row) => ({ ...row, source: config.source })));
  }
  const added = await deps.state.addPendingPrices(rows);
  log.info({ event: "prices.fetched", fetched: rows.length, added, failed: failed.length });
  const { revision } = await ingest(deps);
  if (added > 0) {
    deps.events.publish({ type: "rates", revision, processId: currentProcess()?.processId ?? "" });
  }
  return { added, failed, revision };
}

export async function setPricesFile(
  deps: Pick<Deps, "state" | "ledger" | "repo">,
  input: { path: string; version: number },
) {
  if (!(await knownFiles(deps)).includes(input.path)) {
    throw new ValidationError(`${input.path} is not read by the main journal`, [
      { path: "path", message: "pick a file the main journal includes" },
    ]);
  }
  return deps.state.saveSettings({ pricesFile: input.path }, input.version);
}

export interface PendingPricesPlan {
  file: string;
  pending: PriceRow[];
}

/**
 * Pending prices to write, and where. Null when there are none, or when the
 * prices file is not read by the main journal: writing there would take the
 * prices out of every valuation, so they stay pending.
 */
export async function pendingPricesPlan(
  deps: Pick<Deps, "state" | "ledger" | "repo">,
): Promise<PendingPricesPlan | null> {
  const pending = await deps.state.pendingPrices();
  if (pending.length === 0) return null;
  const { pricesFile } = await deps.state.getSettings();
  if (!(await knownFiles(deps)).includes(pricesFile)) {
    log.warn({ event: "prices.file_not_included", file: pricesFile, pending: pending.length });
    return null;
  }
  return { file: pricesFile, pending };
}

/**
 * A web save with the pending prices merged into the same commit. If the prices
 * file has lines the merge would not keep, the edit is saved alone and the
 * prices stay pending.
 */
export async function withPendingPrices(
  plan: PendingPricesPlan | null,
  read: (path: string) => Promise<string | null>,
  edit: FileChange,
): Promise<{ changes: FileChange[]; prices: boolean }> {
  if (!plan) return { changes: [edit], prices: false };
  const current = edit.path === plan.file ? edit.content : ((await read(plan.file)) ?? "");
  const line = foreignLine(current);
  if (line !== null) {
    log.warn({ event: "prices.not_merged", file: plan.file, line });
    return { changes: [edit], prices: false };
  }
  const merged = mergePrices(current, plan.pending, plan.file);
  const prices = { path: plan.file, content: merged.text };
  if (merged.added.length === 0) return { changes: [edit], prices: true };
  return { changes: edit.path === plan.file ? [prices] : [edit, prices], prices: true };
}

/**
 * ADR 0014 step 1, after a push was fetched: the pending prices in a commit of
 * their own. A prices file the merge cannot keep stops it with a validation
 * error, which the sync run records.
 */
export async function commitPendingPrices(deps: PricesDeps): Promise<number> {
  const plan = await pendingPricesPlan(deps);
  if (!plan) return 0;
  const newest =
    plan.pending
      .map((p) => p.date)
      .sort()
      .at(-1) ?? "";
  let added = 0;
  await deps.repo.commit({
    message: `Add prices up to ${newest}`,
    changes: async (read) => {
      const merged = mergePrices((await read(plan.file)) ?? "", plan.pending, plan.file);
      added = merged.added.length;
      return added > 0 ? [{ path: plan.file, content: merged.text }] : [];
    },
    check: (mainFile) => deps.ledger.check(mainFile),
  });
  await deps.state.deletePendingPrices(plan.pending);
  log.info({ event: "prices.committed", file: plan.file, added });
  return added;
}
