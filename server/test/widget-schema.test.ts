import assert from "node:assert/strict";
import { test } from "node:test";
import { runChecks } from "../src/domain/checks/check.ts";
import { DEFINITION_CHECKS, INPUT_CHECKS } from "../src/domain/checks/widget.ts";
import {
  GridSchema,
  referencedColumns,
  type WidgetDefinition,
  WidgetDefinitionSchema,
} from "../src/domain/widget.ts";

// The input and definition stages of the check pipeline (ADR 0027).
const shapeProblems = (input: unknown) => runChecks(INPUT_CHECKS, { input }, "editor");
const viewProblems = (definition: WidgetDefinition) =>
  runChecks(DEFINITION_CHECKS, { definition }, "editor");

const minimal = {
  title: "Spending",
  query: { sql: "SELECT 1 AS x" },
  view: { echarts: { series: [{ type: "bar", encode: { y: "x" } }] } },
};

test("a minimal definition is valid and defaults window to inherit", () => {
  const parsed = WidgetDefinitionSchema.parse(minimal);
  assert.equal(parsed.window, "inherit");
});

test("windows, choices, params and interactions are accepted", () => {
  const parsed = WidgetDefinitionSchema.parse({
    ...minimal,
    window: { last: "12M" },
    windowChoices: ["inherit", "1W", "ytd", "5Y"],
    query: { sql: "SELECT 1", params: { prefix: "Expenses", depth: 2 } },
    interactions: { drilldown: { param: "prefix", from: "account", when: "has_children" } },
    view: { echarts: {}, seriesFor: { column: "commodity", template: { type: "line" } } },
  });
  assert.deepEqual(parsed.window, { last: "12M" });
});

test("reserved parameters cannot be redefined", () => {
  const result = WidgetDefinitionSchema.safeParse({
    ...minimal,
    query: { sql: "SELECT 1", params: { from: "x" } },
  });
  assert.equal(result.success, false);
});

test("a drill-down parameter must be declared in query.params", () => {
  const result = WidgetDefinitionSchema.safeParse({
    ...minimal,
    interactions: { drilldown: { param: "prefix", from: "account" } },
  });
  assert.equal(result.success, false);
});

test("the grid must fit 12 columns", () => {
  assert.equal(GridSchema.safeParse({ x: 8, y: 0, w: 4, h: 2 }).success, true);
  assert.equal(GridSchema.safeParse({ x: 9, y: 0, w: 4, h: 2 }).success, false);
  assert.equal(GridSchema.safeParse({ x: 0, y: 0, w: 0, h: 2 }).success, false);
});

test("view strings: unknown formatters, templates and label formats are problems", () => {
  const messages = (echarts: Record<string, unknown>) =>
    viewProblems(WidgetDefinitionSchema.parse({ ...minimal, view: { echarts } })).map(
      (p) => `${p.path}: ${p.message}`,
    );
  assert.match(
    messages({ yAxis: { axisLabel: { formatter: "$fmt:pct" } } }).join(),
    /yAxis.axisLabel.formatter: unknown formatter/,
  );
  assert.match(
    messages({ yAxis: { axisLabel: { formatter: "{{value|percent}}" } } }).join(),
    /unknown template/,
  );
  assert.match(
    messages({ series: [{ type: "pie", label: { formatter: "{b}: {@amount|usd}" } }] }).join(),
    /unknown format "usd"/,
  );
  assert.deepEqual(
    messages({ series: [{ type: "pie", label: { formatter: "{b}: {@amount|money} ({d}%)" } }] }),
    [],
  );
  assert.deepEqual(
    messages({ series: [{ type: "pie", label: { formatter: "{b}: {@amount} ({d}%)" } }] }),
    [],
  );
  assert.deepEqual(
    messages({ title: { text: "{{last.total|money}} of {{first.total}}" }, x: "{{repeat}}" }),
    [],
  );
});

test("the schema still reads a stored widget whose view breaks a save-time rule", () => {
  // Stored rows are parsed with the schema on every read; a save-time rule in the
  // schema stopped the server at startup on a widget saved before the rule existed.
  const stored = {
    ...minimal,
    view: { echarts: { series: [{ type: "pie", label: { formatter: "{@amount|money}" } }] } },
  };
  assert.equal(WidgetDefinitionSchema.safeParse(stored).success, true);
});

test("columns read by encode and templates count as referenced", () => {
  const def = WidgetDefinitionSchema.parse({
    ...minimal,
    view: {
      echarts: {
        title: { text: "{{last.total|money}}" },
        series: [
          { type: "line", encode: { x: "date", y: ["a", "b"] }, label: { formatter: "{@note}" } },
        ],
      },
    },
  });
  assert.deepEqual(referencedColumns(def).sort(), ["a", "b", "date", "note", "total"]);
});

test("misplaced keys, which the schema would drop, and a view that draws nothing are problems", () => {
  // The assistant's definition: `series` next to `echarts` instead of inside it.
  const misplaced = {
    ...minimal,
    view: { echarts: { tooltip: {} }, series: [{ type: "pie" }] },
  };
  assert.deepEqual(
    shapeProblems(misplaced).map((p) => p.path),
    ["view.series", "view.echarts"],
  );
  assert.match(shapeProblems(misplaced)[0]?.message ?? "", /go inside view.echarts/);
  assert.deepEqual(
    shapeProblems({ ...minimal, grid: { x: 0 } }).map((p) => p.path),
    ["grid"],
  );
  assert.deepEqual(shapeProblems(minimal), []);
  assert.deepEqual(
    shapeProblems({ ...minimal, view: { echarts: { graphic: [{ type: "text" }] } } }),
    [],
  );
});
