import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createSettings } from "../src/app/settings.ts";
import { createUseCases } from "../src/app/use-cases.ts";
import type { Widgets } from "../src/app/widgets.ts";
import { ConflictError, ValidationError } from "../src/domain/errors.ts";
import type { Deps } from "../src/ports/deps.ts";
import { createTestDeps } from "./support/deps.ts";

let deps: Deps;
let widgets: Widgets;
let sectionId: string;
before(async () => {
  deps = await createTestDeps();
  widgets = createUseCases(deps).widgets;
  sectionId = (await deps.state.listSections())[0]?.id ?? "";
});
const grid = { x: 0, y: 20, w: 6, h: 3 };
// A view that draws whatever the query returns, so these tests are about the query
// and the interactions; the draw stage (ADR 0027) would reject a series with no data.
const view = { echarts: { graphic: [{ type: "text", style: { text: "tile" } }] } };
const base = { from: "2025-01-01", to: "2025-12-31" };

test("a new widget's SQL is dry-run before it is stored", async () => {
  await assert.rejects(
    widgets.create({
      sectionId,
      definition: { title: "Bad", query: { sql: "SELECT nope FROM txn" }, view },
      grid,
    }),
    (error: unknown) =>
      error instanceof ValidationError && error.errors[0]?.check === "rows.query-failed",
  );
  await assert.rejects(
    widgets.create({
      sectionId,
      definition: { title: "", query: { sql: "SELECT 1" }, view },
      grid,
    }),
    ValidationError,
  );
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
  assert.deepEqual(saved.grid.hidden, ["EUR"]);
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

test("a drill-down must lead to new values: a level that repeats or blanks the clicked value is rejected", async () => {
  const pie = {
    echarts: { series: [{ type: "pie", encode: { itemName: "name", value: "amount" } }] },
  };
  const drill = (sql: string) =>
    widgets.create({
      sectionId,
      definition: {
        title: "Drill",
        query: { sql, params: { category: "" } },
        view: pie,
        interactions: { drilldown: { param: "category", from: "name" } },
      },
      grid,
    });
  const expenses = `FROM valued_postings($currency) WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to`;
  const messages = (e: ValidationError) => e.errors.map((x) => x.message).join("; ");
  // The assistant's widget: the second level read the wrong part of the account name.
  await assert.rejects(
    drill(`SELECT CASE WHEN $category = '' THEN split_part(account, ':', 2) ELSE split_part(account, ':', 4) END AS name,
             sum(value) AS amount ${expenses}
             AND ($category = '' OR account LIKE concat('Expenses:', $category, ':%')) GROUP BY 1`),
    (e: unknown) => e instanceof ValidationError && /empty "name"/.test(messages(e)),
  );
  // A level that offers the clicked value again.
  await assert.rejects(
    drill(
      `SELECT split_part(account, ':', 2) AS name, sum(value) AS amount ${expenses} GROUP BY 1`,
    ),
    (e: unknown) => e instanceof ValidationError && /offers ".+" again/.test(messages(e)),
  );
});

test("a pie with a name in several rows, or a drill-down with no clickable row, is rejected", async () => {
  const expenses = `FROM valued_postings($currency) WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to`;
  const pie = (sql: string, extra: Record<string, unknown> = {}) =>
    widgets.create({
      sectionId,
      definition: {
        title: "Pie",
        query: { sql, params: { category: "" } },
        view: {
          echarts: { series: [{ type: "pie", encode: { itemName: "name", value: "amount" } }] },
        },
        ...extra,
      },
      grid,
    });
  const messages = (e: ValidationError) => e.errors.map((x) => x.message).join("; ");
  // The assistant's query: grouped by category and account, so a category repeats.
  await assert.rejects(
    pie(
      `SELECT split_part(account, ':', 2) AS name, sum(value) AS amount ${expenses} GROUP BY 1, account`,
    ),
    (e: unknown) => e instanceof ValidationError && /is in several rows/.test(messages(e)),
  );
  await assert.rejects(
    pie(
      `SELECT split_part(account, ':', 2) AS name, sum(value) AS amount, false AS has_children ${expenses} GROUP BY 1`,
      { interactions: { drilldown: { param: "category", from: "name", when: "has_children" } } },
    ),
    (e: unknown) => e instanceof ValidationError && /no row can be clicked/.test(messages(e)),
  );
});

// FEEDBACK(task2): the assistant's horizontal bar chart had no axes and drew nothing.
// See tasks/task2/ai/36-feedback-bar-without-axes.md
test("a bar series without axes, or with names on a value axis, is rejected", async () => {
  const bars = (echarts: Record<string, unknown>) =>
    widgets.create({
      sectionId,
      definition: {
        title: "Bars",
        query: {
          sql: "SELECT 'Housing' AS name, 100 AS amount UNION ALL SELECT 'Food', 50",
        },
        view: {
          echarts: { ...echarts, series: [{ type: "bar", encode: { x: "amount", y: "name" } }] },
        },
      },
      grid,
    });
  const messages = (e: ValidationError) =>
    e.errors.map((x) => `${x.path}: ${x.message}`).join("; ");
  await assert.rejects(bars({}), (e: unknown) => {
    assert.ok(e instanceof ValidationError);
    assert.match(messages(e), /view\.echarts\.series\.0: a bar series needs xAxis and yAxis/);
    return true;
  });
  // yAxis is a value axis unless told otherwise: the names would draw nothing.
  await assert.rejects(bars({ xAxis: { type: "value" }, yAxis: {} }), (e: unknown) => {
    assert.ok(e instanceof ValidationError);
    assert.match(
      messages(e),
      /encode\.y: "name" holds text \("Housing"\), but yAxis is a value axis/,
    );
    return true;
  });
  const saved = await bars({ xAxis: { type: "value" }, yAxis: { type: "category" } });
  assert.equal(saved.definition.title, "Bars");
});
