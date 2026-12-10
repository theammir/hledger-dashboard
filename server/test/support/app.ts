// The HTTP app over test deps, with the use cases built the way main.ts builds
// them (ADR 0028).

import { createUseCases } from "../../src/app/use-cases.ts";
import { createApp } from "../../src/app.ts";
import type { Deps } from "../../src/ports/deps.ts";

export function createTestApp(deps: Deps, options: Parameters<typeof createApp>[2] = {}) {
  return createApp(deps, createUseCases(deps), options);
}
