import assert from "node:assert/strict";
import { before, test } from "node:test";
import { setMainCurrency } from "../src/app/settings.ts";
import { createWidget, runWidgetQuery, updateWidget } from "../src/app/widgets.ts";
import { ConflictError, QueryFailedError, ValidationError } from "../src/domain/errors.ts";
import type { Deps } from "../src/ports/deps.ts";
import { createTestDeps } from "./support/deps.ts";

let deps: Deps;
before(async () => {
  deps = await createTestDeps();
});
const grid = { x: 0, y: 20, w: 6, h: 3 };
const view = { echarts: { series: [{ type: "bar" }] } };

test("a new widget's SQL is dry-run before it is stored", async () => {
  await assert.rejects(
    createWidget(deps, {
      definition: { title: "Bad", query: { sql: "SELECT nope FROM txn" }, view },
      grid,
    }),
    QueryFailedError,
  );
  await assert.rejects(
    createWidget(deps, { definition: { title: "", query: { sql: "SELECT 1" }, view }, grid }),
    ValidationError,
  );
  const ok = await createWidget(deps, {
    definition: {
      title: "Count",
      query: { sql: "SELECT count(*) AS n FROM txn WHERE date <= $to" },
      view,
    },
    grid,
  });
  assert.equal(ok.origin, "user");
});

test("a stale version is a conflict", async () => {
  const w = await createWidget(deps, {
    definition: { title: "A", query: { sql: "SELECT 1 AS x" }, view },
    grid,
  });
  await updateWidget(deps, w.id, { definition: { ...w.definition, title: "B" }, grid, version: 1 });
  await assert.rejects(
    updateWidget(deps, w.id, { definition: w.definition, grid, version: 1 }),
    ConflictError,
  );
});

test("the window choice overrides the widget's window; reserved and unknown params are rejected", async () => {
  const w = await createWidget(deps, {
    definition: {
      title: "Range",
      query: { sql: "SELECT $from AS f, $to AS t", params: { x: 1 } },
      view,
    },
    grid,
  });
  const base = { from: "2025-01-01", to: "2025-12-31", interval: "month" as const };
  assert.deepEqual((await runWidgetQuery(deps, w.id, { ...base, window: "1M" })).rows, [
    { f: "2025-12-01", t: "2025-12-31" },
  ]);
  await assert.rejects(
    runWidgetQuery(deps, w.id, { ...base, params: { from: "1900-01-01" } }),
    ValidationError,
  );
  await assert.rejects(runWidgetQuery(deps, w.id, { ...base, params: { y: 1 } }), ValidationError);
});

test("UC3: only a currency can be the main currency", async () => {
  const settings = await deps.state.getSettings();
  await assert.rejects(
    setMainCurrency(deps, { currency: "VOO", version: settings.version }),
    ValidationError,
  );
  const next = await setMainCurrency(deps, { currency: "USD", version: settings.version });
  assert.equal(next.mainCurrency, "USD");
});
