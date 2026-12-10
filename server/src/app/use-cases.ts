// ADR 0028: every module of app/ is built once over its dependencies, in the order
// they use each other. main.ts calls this with the adapters it built; the tests
// call it with theirs. The result is what http/ and the jobs get.
import type { Deps } from "../ports/deps.ts";
import { createAssistant } from "./assist.ts";
import { createChecks } from "./checks.ts";
import { createDashboard } from "./dashboard.ts";
import { createDrafts } from "./drafts.ts";
import { createSections } from "./sections.ts";
import { createSettings } from "./settings.ts";
import { createWidgets } from "./widgets.ts";

export function createUseCases(deps: Deps) {
  const sections = createSections(deps);
  const settings = createSettings(deps);
  const checks = createChecks(deps);
  const widgets = createWidgets({ ...deps, checks, sections });
  const drafts = createDrafts({ ...deps, checks, sections });
  // The assistant is off without a model (ADR 0020); its code never sees a null one.
  const assistant = deps.inference
    ? createAssistant({ ...deps, inference: deps.inference, checks, sections })
    : null;
  const dashboard = createDashboard({ ...deps, settings, sections, widgets, assistant });
  return { sections, settings, checks, widgets, drafts, assistant, dashboard };
}
export type UseCases = ReturnType<typeof createUseCases>;
