import assert from "node:assert/strict";
import { test } from "node:test";
import { runChecks } from "../src/domain/checks/check.ts";
import { DEFINITION_CHECKS, INPUT_CHECKS } from "../src/domain/checks/widget.ts";
import {
  GridSchema,
  RESERVED_PARAMS,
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

test("windows, choices, params, interactions and seriesFor are kept as given", () => {
  const given = {
    window: { last: "12M" },
    windowChoices: ["inherit", "1W", "ytd", "5Y"],
    query: { sql: "SELECT 1", params: { prefix: "Expenses", depth: 2 } },
    interactions: { drilldown: { param: "prefix", from: "account", when: "has_children" } },
    view: { echarts: {}, seriesFor: { column: "commodity", template: { type: "line" } } },
  };
  const parsed = WidgetDefinitionSchema.parse({ ...minimal, ...given });
  assert.deepEqual(
    {
      window: parsed.window,
      windowChoices: parsed.windowChoices,
      query: parsed.query,
      interactions: parsed.interactions,
      view: parsed.view,
    },
    given,
  );
});

const issuePaths = (input: unknown) => {
  const result = WidgetDefinitionSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
};

test("reserved parameters cannot be redefined", () => {
  for (const name of RESERVED_PARAMS) {
    const input = { ...minimal, query: { sql: "SELECT 1", params: { [name]: "x" } } };
    assert.deepEqual(issuePaths(input), [`query.params.${name}`], name);
  }
});

test("a drill-down parameter must be declared in query.params", () => {
  const drilldown = { interactions: { drilldown: { param: "prefix", from: "account" } } };
  assert.deepEqual(issuePaths({ ...minimal, ...drilldown }), ["interactions.drilldown.param"]);
  const declared = { sql: "SELECT 1", params: { prefix: "Expenses" } };
  assert.deepEqual(issuePaths({ ...minimal, ...drilldown, query: declared }), []);
});

test("the grid must fit 12 columns and have a positive size", () => {
  const cases: Array<[Record<string, number>, boolean]> = [
    [{ x: 8, y: 0, w: 4, h: 2 }, true],
    [{ x: 0, y: 0, w: 12, h: 1 }, true],
    [{ x: 11, y: 0, w: 1, h: 2 }, true],
    [{ x: 9, y: 0, w: 4, h: 2 }, false],
    [{ x: 0, y: 0, w: 13, h: 2 }, false],
    [{ x: 0, y: 0, w: 0, h: 2 }, false],
    [{ x: 0, y: 0, w: -1, h: 2 }, false],
    [{ x: 0, y: 0, w: 4, h: 0 }, false],
    [{ x: -1, y: 0, w: 4, h: 2 }, false],
    [{ x: 0, y: -1, w: 4, h: 2 }, false],
  ];
  for (const [grid, ok] of cases) {
    assert.equal(GridSchema.safeParse(grid).success, ok, JSON.stringify(grid));
  }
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
