import type { AccountsConfig } from "../domain/roles.ts";
import type { Cache } from "./cache.ts";
import type { Clock } from "./clock.ts";
import type { Events } from "./events.ts";
import type { SyncTrigger } from "./jobs.ts";
import type { Ledger } from "./ledger.ts";
import type { PriceSource } from "./prices.ts";
import type { Repo } from "./repo.ts";
import type { StateStore } from "./state.ts";

/** Everything the use cases may need; built only in main.ts (ADR 0010). */
export interface Deps {
  ledger: Ledger;
  cache: Cache;
  state: StateStore;
  repo: Repo;
  prices: PriceSource;
  clock: Clock;
  events: Events;
  accounts: AccountsConfig;
  sync: SyncTrigger;
}
