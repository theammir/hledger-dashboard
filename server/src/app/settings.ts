import { ValidationError } from "../domain/errors.ts";
import type { Deps } from "../ports/deps.ts";
import type { Settings } from "../ports/state.ts";

export const getSettings = (deps: Pick<Deps, "state">): Promise<Settings> =>
  deps.state.getSettings();

/** UC3: only a commodity of kind `currency` can be the main currency. */
export async function setMainCurrency(
  deps: Pick<Deps, "state" | "cache">,
  input: { currency: string; version: number },
): Promise<Settings> {
  const commodity = (await deps.cache.commodities()).find((c) => c.symbol === input.currency);
  if (commodity?.kind !== "currency") {
    throw new ValidationError(`${input.currency} is not a currency in the journal`, [
      { path: "currency", message: "pick a commodity tagged kind: currency" },
    ]);
  }
  return deps.state.saveSettings({ mainCurrency: input.currency }, input.version);
}
