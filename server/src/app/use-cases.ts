// ADR 0028: every module of app/ is built once over its dependencies, in the order
// they use each other. main.ts calls this with the adapters it built; the tests
// call it with theirs. The result is what http/ and the jobs get.
import type { AccountsConfig } from "../domain/roles.ts";
import type { Deps } from "../ports/deps.ts";
import { createAssistant } from "./assist.ts";
import { createChecks } from "./checks.ts";
import { createDashboard } from "./dashboard.ts";
import { createDrafts } from "./drafts.ts";
import { createFiles } from "./files.ts";
import { createHealth } from "./health.ts";
import { createIngest } from "./ingest.ts";
import { createJournal } from "./journal.ts";
import { createPrices } from "./prices.ts";
import { createReference } from "./reference.ts";
import { createSections } from "./sections.ts";
import { createSettings } from "./settings.ts";
import { createSync } from "./sync.ts";
import { createWidgets } from "./widgets.ts";

export function createUseCases(deps: Deps, config: { accounts: AccountsConfig }) {
  const { accounts } = config;
  const health = createHealth(deps);
  const files = createFiles(deps);
  // One ingest for the whole process: its queue keeps rebuilds in order.
  const ingest = createIngest({ ...deps, accounts });
  const prices = createPrices({ ...deps, ingest, files });
  const journal = createJournal({ ...deps, files, ingest, prices });
  const sync = createSync({ ...deps, ingest, prices });
  const sections = createSections(deps);
  const settings = createSettings(deps);
  const checks = createChecks(deps);
  const widgets = createWidgets({ ...deps, checks, sections });
  const drafts = createDrafts({ ...deps, checks, sections });
  // The assistant is off without a model (ADR 0020); its code never sees a null one.
  const reference = createReference(deps);
  const assistant = deps.inference
    ? createAssistant({
        ...deps,
        inference: deps.inference,
        accounts,
        checks,
        sections,
        reference,
      })
    : null;
  const dashboard = createDashboard({ ...deps, settings, sections, widgets, assistant });
  return {
    health,
    ingest,
    prices,
    journal,
    sync,
    sections,
    settings,
    checks,
    widgets,
    drafts,
    assistant,
    dashboard,
  };
}
export type UseCases = ReturnType<typeof createUseCases>;
