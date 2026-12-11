// The check pipeline of ADR 0027: one input per check id that trips it, run the
// way the assistant's proposals are checked. A check added to the registry without
// a case here fails the last test, so every check keeps an example.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { type Checks, createChecks } from "../src/app/checks.ts";
import { DRAFT_CHECKS } from "../src/domain/checks/draft.ts";
import { DRAW_CHECKS } from "../src/domain/checks/draw.ts";
import {
  DEFINITION_CHECKS,
  DRILL_CHECKS,
  INPUT_CHECKS,
  ROWS_CHECKS,
} from "../src/domain/checks/widget.ts";
import type { Widget } from "../src/domain/widget.ts";
import type { Deps } from "../src/ports/deps.ts";
import { createTestDeps } from "./support/deps.ts";

let deps: Deps;
let checks: Checks;
let dashboard: Widget[];
let sectionId: string;
let spending: Widget;
before(async () => {
  deps = await createTestDeps();
  checks = createChecks(deps);
  dashboard = await deps.state.listWidgets();
  spending = dashboard.find((w) => w.definition.title === "Spending") as Widget;
  sectionId = spending.sectionId;
});

const rows = "SELECT * FROM (VALUES ('A', 3), ('B', 4)) t(name, value)";
const bars = {
  xAxis: { type: "category" },
  yAxis: {},
  series: [{ type: "bar", encode: { x: "name", y: "value" } }],
};
const days = "SELECT * FROM (VALUES ('2025-03-01', 3), ('2025-03-02', 4)) t(day, amount)";
/** A calendar heatmap over `days`, with the given calendar component. */
const calendar = (component: Record<string, unknown>) => ({
  visualMap: { min: 0, max: 4, show: false },
  calendar: component,
  series: [
    { type: "heatmap", coordinateSystem: "calendar", encode: { time: "day", value: "amount" } },
  ],
});
const widget = (view: Record<string, unknown>, sql = rows, extra: object = {}) => ({
  title: "Probe",
  query: { sql },
  view: { echarts: view },
  ...extra,
});
const free = { x: 0, y: 150, w: 6, h: 4 };
const add = (definition: unknown, grid = free) => ({ op: "add", definition, grid });

/** A proposal that trips each check, by check id. */
const CASES: Record<string, () => unknown[]> = {
  "input.proposal-shape": () => [],
  "input.unknown-key": () => [
    add({ ...widget({}), view: { echarts: {}, series: [{ type: "bar" }] } }),
  ],
  "input.nothing-to-draw": () => [add(widget({}))],
  "definition.schema": () => [add({ ...widget(bars), title: "" })],
  "definition.view-string": () => [
    add(widget({ ...bars, tooltip: { valueFormatter: "$fmt:usd" } })),
  ],
  "definition.axes-missing": () => [add(widget({ series: bars.series }))],
  "definition.query-parameter": () => [add(widget(calendar({ range: ["$from", "$to"] }), days))],
  "definition.calendar-range": () => [add(widget(calendar({}), days))],
  "rows.query-failed": () => [add(widget(bars, "SELECT nope"))],
  "rows.missing-column": () => [
    add(widget({ ...bars, series: [{ type: "bar", encode: { x: "name", y: "missing" } }] })),
  ],
  "rows.repeated-name": () => [
    add(
      widget(
        { series: [{ type: "pie", encode: { itemName: "name", value: "value" } }] },
        "SELECT * FROM (VALUES ('A', 3), ('A', 4)) t(name, value)",
      ),
    ),
  ],
  "rows.never-clickable": () => [
    add(
      widget(
        { series: [{ type: "pie", encode: { itemName: "name", value: "value" } }] },
        "SELECT name, value, false AS more FROM (VALUES ('A', 3)) t(name, value) WHERE $p = $p",
        {
          query: {
            sql: "SELECT name, value, false AS more FROM (VALUES ('A', 3)) t(name, value) WHERE $p = $p",
            params: { p: "" },
          },
          interactions: { drilldown: { param: "p", from: "name", when: "more" } },
        },
      ),
    ),
  ],
  "rows.empty-drill-value": () => [
    add({
      ...widget({ series: [{ type: "pie", encode: { itemName: "name", value: "value" } }] }),
      query: {
        sql: "SELECT * FROM (VALUES ('', 3), ('B', 4)) t(name, value) WHERE $p = $p",
        params: { p: "" },
      },
      interactions: { drilldown: { param: "p", from: "name" } },
    }),
  ],
  "rows.text-on-value-axis": () => [
    add(
      widget({
        xAxis: { type: "value" },
        yAxis: {},
        series: [{ type: "bar", encode: { x: "value", y: "name" } }],
      }),
    ),
  ],
  "drill.leads-nowhere": () => [
    add({
      ...widget({ series: [{ type: "pie", encode: { itemName: "name", value: "value" } }] }),
      query: { sql: `${rows} WHERE $p = $p`, params: { p: "" } },
      interactions: { drilldown: { param: "p", from: "name" } },
    }),
  ],
  "draw.threw": () => [add(widget({ ...bars, series: [{ ...bars.series[0], xAxisIndex: 3 }] }))],
  "draw.echarts-error": () => [add(widget({ series: [{ type: "sunbrust" }] }))],
  "draw.echarts-warning": () => [
    add(widget({ ...bars, series: [{ ...bars.series[0], itemStyle: { normal: {} } }] })),
  ],
  // Found by the draw, with no rule of its own: a graph needs a layout or positions.
  "draw.encode-dimension": () => [
    add(
      widget({
        ...bars,
        series: [{ type: "bar", encode: { x: "name", y: "value", time: "name" } }],
      }),
    ),
  ],
  "draw.series-drew-nothing": () => [
    add(
      widget(
        { series: [{ type: "graph", encode: { source: "s", target: "t", value: "v" } }] },
        "SELECT * FROM (VALUES ('a', 'b', 1)) t(s, t, v)",
      ),
    ),
  ],
  "draw.nothing-drawn": () => [add(widget({ graphic: [{ type: "group", children: [] }] }))],
  "draft.unknown-widget": () => [{ op: "remove", widgetId: "no-such-widget" }],
  "draft.overlap": () => [add(widget(bars), { ...spending.grid })],
  "draft.dropped-keys": () => {
    const { follows: _, ...rest } = spending.definition;
    return [{ op: "replace", widgetId: spending.id, definition: rest }];
  },
  "draft.unset-variable": () => [
    add({
      ...widget(bars, `${rows} WHERE $who = $who`),
      query: { sql: `${rows} WHERE $who = $who`, params: { who: "x" } },
      follows: { values: ["who"] },
    }),
  ],
};

/** What the finding must say, for checks whose message tells the author how to fix it. */
const MESSAGES: Record<string, RegExp> = {
  // FEEDBACK(task2): the assistant's horizontal bar chart had no axes and drew nothing.
  // See tasks/task2/ai/36-feedback-bar-without-axes.md
  "definition.axes-missing": /^a bar series needs xAxis and yAxis/,
  // yAxis is a value axis unless told otherwise: the names would draw nothing.
  "rows.text-on-value-axis": /^"name" holds text \("A"\), but yAxis is a value axis/,
  "rows.repeated-name": /"A" is in several rows/,
  "rows.never-clickable": /no row can be clicked/,
  "rows.empty-drill-value": /empty "name"/,
  "drill.leads-nowhere": /offers "A" again/,
};

const propose = (changes: unknown[]) =>
  checks.proposal(
    { sectionId, stored: dashboard.filter((w) => w.sectionId === sectionId), dashboard, draft: [] },
    { summary: "probe", changes },
  );

for (const [id, changes] of Object.entries(CASES)) {
  test(`${id} finds its case`, async () => {
    const report = await propose(changes());
    const found = report.findings.filter((f) => f.check === id);
    assert.ok(found.length > 0, `${id}: ${JSON.stringify(report.findings, null, 1)}`);
    const warnOnly = ["draw.echarts-warning", "draft.dropped-keys", "draft.unset-variable"];
    assert.equal(found[0]?.severity, warnOnly.includes(id) ? "warn" : "reject");
    const message = MESSAGES[id];
    if (message) assert.match(found[0]?.message ?? "", message);
    if (warnOnly.includes(id)) assert.ok(report.accepted, `${id} should not reject`);
  });
}

test("every check in the registry has a case above", () => {
  const ids = [
    ...[INPUT_CHECKS, DEFINITION_CHECKS, ROWS_CHECKS, DRILL_CHECKS, DRAW_CHECKS, DRAFT_CHECKS]
      .flat()
      .map((c) => c.id),
    "definition.schema",
    "input.proposal-shape",
  ];
  assert.equal(new Set(ids).size, ids.length, "check ids are unique");
  assert.deepEqual(ids.filter((id) => !(id in CASES)).sort(), []);
});

test("every preset passes every check, as the editor runs them", async () => {
  for (const w of dashboard) {
    const report = await checks.widget(w.definition, {
      condition: "editor",
      base: await checks.sampleBase(),
      grid: w.grid,
    });
    assert.deepEqual(
      report.findings.filter((f) => f.severity === "reject"),
      [],
      w.definition.title,
    );
  }
});

// ADR 0029: a draw that throws says which key to fix, or which part of ECharts
// failed and what the reference says about it.
test("a draw that throws names the key without which it draws", async () => {
  const report = await propose([
    add(widget({ ...bars, series: [{ ...bars.series[0], xAxisIndex: 3 }] })),
  ]);
  const [finding] = report.findings.filter((f) => f.check === "draw.threw");
  assert.equal(finding?.path, "changes.0.definition.view.echarts.series.0.xAxisIndex");
  assert.match(finding?.message ?? "", /draws without view\.echarts\.series\.0\.xAxisIndex/);
  assert.match(
    finding?.message ?? "",
    /reference for series-bar\.xAxisIndex: The index of the xAxis/,
  );
});

test("a draw that throws in a required key names the part and its required keys", async () => {
  const report = await propose([add(widget(calendar({ range: ["start", "end"] }), days))]);
  const [finding] = report.findings.filter((f) => f.check === "draw.threw");
  assert.match(finding?.message ?? "", /It failed in ECharts' code for calendar\./);
  assert.match(finding?.message ?? "", /- range: Required, range of Calendar coordinates/);
});

test("an encode key the coordinate system does not have is named", async () => {
  const view = {
    ...calendar({ range: "2025" }),
    series: [{ type: "heatmap", coordinateSystem: "calendar", encode: { x: "day", y: "amount" } }],
  };
  const report = await propose([add(widget(view, days))]);
  const found = report.findings.filter((f) => f.check === "draw.encode-dimension");
  assert.equal(found[0]?.path, "changes.0.definition.view.echarts.series.0.encode");
  assert.match(
    found[0]?.message ?? "",
    /encode "x", "y" is not a dimension .* it has "time", "value"/,
  );
});

// The two failures of the eval (tasks/task2/ai/40-feedback-eval-findings.md), written
// the way the guide and the check's message say.
test("a calendar with a range from the rows, and a sankey from rows, pass", async () => {
  const sankey = widget(
    { series: [{ type: "sankey", encode: { source: "s", target: "t", value: "v" } }] },
    "SELECT * FROM (VALUES ('Salary', 'Food', 3), ('Salary', 'Rent', 4)) t(s, t, v)",
  );
  const report = await propose([
    add(widget(calendar({ range: ["{{first.day}}", "{{last.day}}"] }), days)),
    add(sankey, { ...free, y: 160 }),
  ]);
  assert.deepEqual(report.findings, []);
  assert.ok(report.accepted);
});

test("all problems of a stage come in one reply, for every widget of a proposal", async () => {
  const report = await propose([
    add(widget({ ...bars, tooltip: { valueFormatter: "$fmt:usd" }, title: { text: "{{x|usd}}" } })),
    add(widget(bars, "SELECT nope"), { ...free, y: 160 }),
  ]);
  const ids = report.findings.map((f) => `${f.path} ${f.check}`);
  assert.ok(
    ids.includes("changes.0.definition.view.echarts.tooltip.valueFormatter definition.view-string"),
  );
  assert.ok(ids.includes("changes.0.definition.view.echarts.title.text definition.view-string"));
  assert.ok(ids.includes("changes.1.definition.query.sql rows.query-failed"));
});

test("the editor is not told about overlap or dropped keys, but hears about unset variables", async () => {
  const { follows: _, ...rest } = spending.definition;
  const saved = await checks.editorSave({
    id: spending.id,
    sectionId,
    definition: {
      ...rest,
      follows: { values: ["who"] },
      query: { ...rest.query, params: { ...rest.query.params, who: "x" } },
    },
    grid: { ...spending.grid, x: 0 },
  });
  assert.deepEqual(saved.warnings, [
    'No widget sets "who" yet; until one does, the default applies.',
  ]);
});
