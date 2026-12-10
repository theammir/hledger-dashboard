// ADR 0028: every module of app/ is built once over its dependencies, in the order
// they use each other. main.ts calls this with the adapters it built; the tests
// call it with theirs. The result is what http/ and the jobs get.
import type { Deps } from "../ports/deps.ts";
import { createSections } from "./sections.ts";
import { createSettings } from "./settings.ts";

export function createUseCases(deps: Deps) {
  const sections = createSections(deps);
  const settings = createSettings(deps);
  return { sections, settings };
}
export type UseCases = ReturnType<typeof createUseCases>;
