import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createSettings } from "../src/app/settings.ts";
import type { Widgets } from "../src/app/widgets.ts";
import { ConflictError, ValidationError } from "../src/domain/errors.ts";
import type { Deps } from "../src/ports/deps.ts";
import { createTestDeps, testUseCases } from "./support/deps.ts";

let deps: Deps;
let widgets: Widgets;
let sectionId: string;
before(async () => {
  deps = await createTestDeps();
  widgets = testUseCases(deps).widgets;
  sectionId = (await deps.state.listSections())[0]?.id ?? "";
});
const grid = { x: 0, y: 20, w: 6, h: 3 };
// A view that draws whatever the query returns, so these tests are about the query
// and the interactions; the draw stage (ADR 0027) would reject a series with no data.
const view = { echarts: { graphic: [{ type: "text", style: { text: "tile" } }] } };
const base = { from: "2025-01-01", to: "2025-12-31" };

test("a widget whose SQL fails the dry-run is not stored", async () => {
  const before = (await deps.state.listWidgets()).length;
  await assert.rejects(
    widgets.create({
      sectionId,
      definition: { title: "Bad", query: { sql: "SELECT nope FROM txn" }, view },
      grid,
    }),
    (error: unknown) =>
      error instanceof ValidationError && error.errors[0]?.check === "rows.query-failed",
  );
  assert.equal((await deps.state.listWidgets()).length, before);
  const ok = await widgets.create({
    sectionId,
    definition: {
      title: "Count",
      query: { sql: "SELECT count(*) AS n FROM txn WHERE date <= $to" },
      view,
    },
    grid,
  });
  assert.equal(ok.origin, "user");
  assert.equal((await deps.state.getWidget(ok.id))?.definition.title, "Count");
  assert.equal((await deps.state.listWidgets()).length, before + 1);
});

test("a widget with an empty title fails the schema check and is not stored", async () => {
  const before = (await deps.state.listWidgets()).length;
  await assert.rejects(
    widgets.create({
      sectionId,
      definition: { title: "", query: { sql: "SELECT 1" }, view },
      grid,
    }),
    (error: unknown) =>
      error instanceof ValidationError && error.errors[0]?.check === "definition.schema",
  );
  assert.equal((await deps.state.listWidgets()).length, before);
});

test("a stale version is a conflict", async () => {
  const w = await widgets.create({
    sectionId,
    definition: { title: "A", query: { sql: "SELECT 1 AS x" }, view },
    grid,
  });
  await widgets.update(w.id, {
    sectionId,
    definition: { ...w.definition, title: "B" },
    grid,
    version: 1,
  });
  await assert.rejects(
    widgets.update(w.id, {
      sectionId,
      definition: w.definition,
      grid,
      version: 1,
    }),
    ConflictError,
  );
});

test("the window choice overrides the widget's window; reserved and unknown params are rejected", async () => {
  const w = await widgets.create({
    sectionId,
    definition: {
      title: "Range",
      query: { sql: "SELECT $from AS f, $to AS t", params: { x: 1 } },
      view,
    },
    grid,
  });
  assert.deepEqual((await widgets.run(w.id, { ...base, window: "1M" })).rows, [
    { f: "2025-12-01", t: "2025-12-31" },
  ]);
  await assert.rejects(
    widgets.run(w.id, { ...base, params: { from: "1900-01-01" } }),
    ValidationError,
  );
  await assert.rejects(widgets.run(w.id, { ...base, params: { y: 1 } }), ValidationError);
});

test("$bucket is bound only for widgets that declare one, and only to offered choices", async () => {
  const w = await widgets.create({
    sectionId,
    definition: {
      title: "Buckets",
      bucket: "month",
      bucketChoices: ["month", "year"],
      query: { sql: "SELECT $bucket AS b" },
      view,
    },
    grid,
  });
  assert.deepEqual((await widgets.run(w.id, base)).rows, [{ b: "month" }]);
  assert.deepEqual((await widgets.run(w.id, { ...base, bucket: "year" })).rows, [{ b: "year" }]);
  await assert.rejects(widgets.run(w.id, { ...base, bucket: "day" }), ValidationError);
  await assert.rejects(
    widgets.create({
      sectionId,
      definition: { title: "No bucket", query: { sql: "SELECT $bucket AS b" }, view },
      grid,
    }),
    (error: unknown) =>
      error instanceof ValidationError && error.errors[0]?.check === "rows.query-failed",
  );
});

test("columns read by select and drill-down must be in the dry-run result", async () => {
  const definition = {
    title: "Months",
    query: { sql: "SELECT DATE '2025-01-01' AS start, 1 AS n" },
    interactions: { select: { set: { focus: { from: "start", to: "end" } } } },
    view,
  };
  const error = await widgets
    .create({
      sectionId,
      definition,
      grid,
    })
    .catch((e: unknown) => e);
  assert.ok(error instanceof ValidationError);
  assert.deepEqual(error.errors, [
    { path: "query.sql", message: 'no column "end" in the result', check: "rows.missing-column" },
  ]);
});

test("a repeated widget's column must be in the dry-run result (ADR 0018)", async () => {
  const definition = {
    title: "{{repeat}}",
    query: { sql: "SELECT 'USD' AS commodity, 1 AS rate" },
    view: {
      echarts: { graphic: [{ type: "text", style: { text: "n" } }] },
      repeat: { column: "symbol" },
    },
  };
  const error = await widgets
    .create({
      sectionId,
      definition,
      grid,
    })
    .catch((e: unknown) => e);
  assert.ok(error instanceof ValidationError);
  assert.deepEqual(error.errors, [
    {
      path: "query.sql",
      message: 'no column "symbol" in the result',
      check: "rows.missing-column",
    },
  ]);
  const saved = await widgets.create({
    sectionId,
    definition: {
      ...definition,
      view: {
        echarts: { graphic: [{ type: "text", style: { text: "n" } }] },
        repeat: { column: "commodity" },
      },
    },
    grid: { ...grid, hidden: ["EUR"] },
  });
  assert.deepEqual((await deps.state.getWidget(saved.id))?.grid.hidden, ["EUR"]);
});

test("followed values must be declared; a widget cannot set and follow one variable", async () => {
  const issues = async (definition: Record<string, unknown>) => {
    const error = await widgets
      .create({
        sectionId,
        definition: { title: "V", query: { sql: "SELECT 1 AS account" }, view, ...definition },
        grid,
      } as never)
      .catch((e: unknown) => e);
    assert.ok(error instanceof ValidationError);
    return error.errors.map((e) => e.message);
  };
  assert.deepEqual(await issues({ follows: { values: ["account"] } }), [
    "declare $account with a default in query.params",
  ]);
  assert.deepEqual(
    await issues({
      follows: { range: "focus" },
      interactions: { select: { set: { focus: "account" } } },
    }),
    ['a widget cannot set and follow "focus"'],
  );
});

test("following a variable no widget sets is saved with a warning", async () => {
  const follower = await widgets.create({
    sectionId,
    definition: {
      title: "Follower",
      follows: { range: "period_of_interest" },
      query: { sql: "SELECT 1 AS x" },
      view,
    },
    grid,
  });
  assert.equal(follower.warnings.length, 1);
  assert.match(follower.warnings[0] ?? "", /period_of_interest/);
  const setter = await widgets.create({
    sectionId,
    definition: {
      title: "Setter",
      query: { sql: "SELECT '2025-01-01' AS a, '2025-01-31' AS b" },
      interactions: { select: { set: { period_of_interest: { from: "a", to: "b" } } } },
      view,
    },
    grid,
  });
  assert.deepEqual(setter.warnings, []);
  const again = await widgets.update(follower.id, {
    sectionId,
    definition: follower.definition,
    grid,
    version: follower.version,
  });
  assert.deepEqual(again.warnings, []);
});

test("UC3: only a currency can be the main currency", async () => {
  const settings = await deps.state.getSettings();
  await assert.rejects(
    createSettings(deps).setMainCurrency({ currency: "VOO", version: settings.version }),
    ValidationError,
  );
  const next = await createSettings(deps).setMainCurrency({
    currency: "USD",
    version: settings.version,
  });
  assert.equal(next.mainCurrency, "USD");
});

// Each check has its own case in server/test/checks.test.ts; this only shows that create runs them.
test("create turns a reject-level check into a ValidationError and stores nothing", async () => {
  const before = (await deps.state.listWidgets()).length;
  const bars = (echarts: Record<string, unknown>) =>
    widgets.create({
      sectionId,
      definition: {
        title: "Bars",
        query: { sql: "SELECT 'Housing' AS name, 100 AS amount UNION ALL SELECT 'Food', 50" },
        view: {
          echarts: { ...echarts, series: [{ type: "bar", encode: { x: "amount", y: "name" } }] },
        },
      },
      grid,
    });
  await assert.rejects(
    bars({}),
    (e: unknown) =>
      e instanceof ValidationError &&
      e.errors.some(
        (x) => x.check === "definition.axes-missing" && x.path === "view.echarts.series.0",
      ),
  );
  assert.equal((await deps.state.listWidgets()).length, before);
  const saved = await bars({ xAxis: { type: "value" }, yAxis: { type: "category" } });
  assert.deepEqual(saved.warnings, []);
  assert.equal((await deps.state.listWidgets()).length, before + 1);
});
