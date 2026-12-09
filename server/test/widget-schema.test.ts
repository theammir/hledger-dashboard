import assert from "node:assert/strict";
import { test } from "node:test";
import { GridSchema, referencedColumns, WidgetDefinitionSchema } from "../src/domain/widget.ts";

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

test("view strings: unknown formatters and templates, and formats in ECharts templates, are rejected", () => {
  const withView = (echarts: Record<string, unknown>) =>
    WidgetDefinitionSchema.safeParse({ ...minimal, view: { echarts } });
  const messages = (echarts: Record<string, unknown>) => {
    const result = withView(echarts);
    return result.success
      ? []
      : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  };
  assert.match(
    messages({ yAxis: { axisLabel: { formatter: "$fmt:pct" } } }).join(),
    /yAxis.axisLabel.formatter: unknown formatter/,
  );
  assert.match(
    messages({ yAxis: { axisLabel: { formatter: "{{value|percent}}" } } }).join(),
    /unknown template/,
  );
  assert.match(
    messages({ series: [{ type: "pie", label: { formatter: "{b}: {@amount|money}" } }] }).join(),
    /take no format/,
  );
  assert.equal(
    withView({ series: [{ type: "pie", label: { formatter: "{b}: {@amount} ({d}%)" } }] }).success,
    true,
  );
  assert.equal(
    withView({ title: { text: "{{last.total|money}} of {{first.total}}" }, x: "{{repeat}}" })
      .success,
    true,
  );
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
