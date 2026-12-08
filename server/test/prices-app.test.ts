import assert from "node:assert/strict";
import { test } from "node:test";
import { refreshPrices } from "../src/app/prices.ts";
import { createTestDeps } from "./support/deps.ts";

test("UC7: stub prices become pending prices and new rates; a repeat adds nothing", async () => {
  const deps = await createTestDeps();
  const events: string[] = [];
  deps.events.subscribe((e) => events.push(e.type));
  const first = await refreshPrices(deps);
  assert.equal(first.added, 2);
  const { rows } = await deps.cache.query(
    "SELECT rate FROM rate WHERE commodity = 'USD' AND currency = 'UAH' AND date = $d",
    { d: "2026-01-15" },
  );
  assert.deepEqual(rows, [{ rate: 41.5 }]);
  assert.equal((await refreshPrices(deps)).added, 0);
  assert.deepEqual(events, ["rates", "rates"]);
});
