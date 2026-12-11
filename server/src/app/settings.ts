import { ValidationError } from "../domain/errors.ts";
import type { Deps } from "../ports/deps.ts";
import type { Settings } from "../ports/state.ts";

export function createSettings(deps: Pick<Deps, "state" | "cache">) {
  const { state, cache } = deps;

  /** UC3: only a commodity of kind `currency` can be the main currency. */
  async function setMainCurrency(input: { currency: string; version: number }): Promise<Settings> {
    const commodity = (await cache.commodities()).find((c) => c.symbol === input.currency);
    if (commodity?.kind !== "currency") {
      throw new ValidationError(`${input.currency} is not a currency in the journal`, [
        { path: "currency", message: "pick a commodity tagged kind: currency" },
      ]);
    }
    return state.saveSettings({ mainCurrency: input.currency }, input.version);
  }

  return { get: (): Promise<Settings> => state.getSettings(), setMainCurrency };
}
export type SettingsUseCases = ReturnType<typeof createSettings>;
