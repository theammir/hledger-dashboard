import type { Cache } from "./cache.ts";
import type { Clock } from "./clock.ts";
import type { Drawer } from "./draw.ts";
import type { Events } from "./events.ts";
import type { Inference } from "./inference.ts";
import type { Ledger } from "./ledger.ts";
import type { OptionDocs } from "./option-docs.ts";
import type { PriceFeed } from "./prices.ts";
import type { Rates } from "./rates.ts";
import type { Repo } from "./repo.ts";
import type { StateStore } from "./state.ts";

/**
 * The ports the use cases may need, built only in main.ts (ADR 0010). Ports only:
 * configuration and the sync trigger are passed where they are used (ADR 0028).
 */
export interface Deps {
  ledger: Ledger;
  /** Daily exchange rates, computed by hledger through the rates library (ADR 0035). */
  rates: Rates;
  cache: Cache;
  state: StateStore;
  repo: Repo;
  prices: PriceFeed;
  clock: Clock;
  /** Draws a widget on the server, for the checks of ADR 0027. */
  draw: Drawer;
  events: Events;
  /** ECharts' option reference, for the assistant's tools (ADR 0029). */
  docs: OptionDocs;
  /** Null when no model is configured: the assistant is off (ADR 0020). */
  inference: Inference | null;
}
