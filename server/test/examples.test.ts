// The examples the assistant reads with get_example (ADR 0029): each one passes
// every check on the test journal, as the widget editor runs them, without a
// warning, and names only parts that ECharts' reference has.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { type Checks, createChecks } from "../src/app/checks.ts";
import type { Deps } from "../src/ports/deps.ts";
import { EXAMPLES } from "../src/presets/examples.ts";
import { createTestDeps } from "./support/deps.ts";

let deps: Deps;
let checks: Checks;
before(async () => {
  deps = await createTestDeps();
  checks = createChecks(deps);
});

test("example kinds are unique", () => {
  const kinds = EXAMPLES.map((e) => e.kind);
  assert.equal(new Set(kinds).size, kinds.length);
});

for (const example of EXAMPLES) {
  test(`the ${example.kind} example passes every check`, async () => {
    const report = await checks.widget(example.definition, {
      condition: "editor",
      base: await checks.sampleBase(),
      grid: { w: 6, h: 4 },
    });
    assert.deepEqual(report.findings, []);
  });

  test(`the ${example.kind} example names parts of the reference`, () => {
    const parts = deps.docs.parts();
    assert.deepEqual(
      example.parts.filter((p) => !parts.includes(p)),
      [],
    );
  });
}
