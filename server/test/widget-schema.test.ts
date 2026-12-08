import assert from "node:assert/strict";
import { test } from "node:test";
import { GridSchema, WidgetDefinitionSchema } from "../src/domain/widget.ts";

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
