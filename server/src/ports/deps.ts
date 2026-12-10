import type { AccountsConfig } from "../domain/roles.ts";
import type { Cache } from "./cache.ts";
import type { Clock } from "./clock.ts";
import type { Drawer } from "./draw.ts";
import type { Events } from "./events.ts";
import type { Inference } from "./inference.ts";
import type { SyncTrigger } from "./jobs.ts";
import type { Ledger } from "./ledger.ts";
import type { PriceFeed } from "./prices.ts";
import type { Repo } from "./repo.ts";
import type { StateStore } from "./state.ts";

/** Everything the use cases may need; built only in main.ts (ADR 0010). */
export interface Deps {
  ledger: Ledger;
  cache: Cache;
  state: StateStore;
  repo: Repo;
  prices: PriceFeed;
  clock: Clock;
  /** Draws a widget on the server, for the checks of ADR 0027. */
  draw: Drawer;
  events: Events;
  accounts: AccountsConfig;
  sync: SyncTrigger;
  /** Null when no model is configured: the assistant is off (ADR 0020). */
  inference: Inference | null;
}
