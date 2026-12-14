// The HTTP app over test deps, with the use cases and the sync runner built the
// way main.ts builds them (ADR 0028).
import { createApp } from "../../src/app.ts";
import { createReadiness } from "../../src/jobs/readiness.ts";
import { createSyncRunner } from "../../src/jobs/sync-runner.ts";
import type { Deps } from "../../src/ports/deps.ts";
import type { Readiness, SyncTrigger } from "../../src/ports/jobs.ts";
import { testUseCases } from "./deps.ts";

export function createTestApp(
  deps: Deps,
  options: {
    sync?: SyncTrigger;
    webhook?: Parameters<typeof createApp>[1]["webhook"];
    /** Defaults to a server whose first ingest is done. */
    readiness?: Readiness;
  } = {},
) {
  const app = testUseCases(deps);
  const sync =
    options.sync ??
    createSyncRunner({
      clock: deps.clock,
      run: () => app.sync.once(),
      record: (run) => deps.state.recordSyncRun(run),
    });
  return createApp(app, {
    events: deps.events,
    sync,
    readiness: options.readiness ?? readyServer(),
    webhook: options.webhook,
  });
}

function readyServer(): Readiness {
  const readiness = createReadiness();
  readiness.set("ingest", "done");
  return readiness;
}
