import assert from "node:assert/strict";
import { test } from "node:test";
import { buildOption, fillTemplates } from "../src/view/build-option.ts";

const ctx = (rows: Array<Record<string, unknown>>) => ({
  rows,
  params: { from: "2025-01-01", to: "2025-12-31" },
  currency: "UAH",
});

test("rows become dataset 0", () => {
  const option = buildOption({ view: { echarts: { series: [{ type: "bar" }] } } }, ctx([{ x: 1 }]));
  assert.deepEqual(option.dataset, [{ source: [{ x: 1 }] }]);
});

test("templates read the last row, the first row and the params, with formats", () => {
  const option = buildOption(
    {
      view: {
        echarts: {
          graphic: [
            {
              style: {
                text: "{{last.v|money}} / {{first.v|percent}} / {{params.from}} / {{last.missing}}",
              },
            },
          ],
        },
      },
    },
    ctx([{ v: 0.25 }, { v: 1234567.4 }]),
  ) as { graphic: Array<{ style: { text: string } }> };
  assert.equal(option.graphic[0]?.style.text, "1,234,567 UAH / 25.0% / 2025-01-01 / —");
});

test("null values render as a dash", () => {
  const option = buildOption(
    { view: { echarts: { title: { text: "{{last.rate|percent}}" } } } },
    ctx([{ rate: null }]),
  );
  assert.deepEqual(option.title, { text: "—" });
  const empty = buildOption({ view: { echarts: { title: { text: "{{last.rate}}" } } } }, ctx([]));
  assert.deepEqual(empty.title, { text: "—" });
});

test("$fmt strings become formatter functions", () => {
  const option = buildOption(
    { view: { echarts: { tooltip: { valueFormatter: "$fmt:money" } } } },
    ctx([]),
  ) as {
    tooltip: { valueFormatter: (v: unknown) => string };
  };
  assert.equal(option.tooltip.valueFormatter(1500), "1,500 UAH");
  assert.throws(() => buildOption({ view: { echarts: { x: "$fmt:nope" } } }, ctx([])), /nope/);
});

test("$fmt in a series label formats the encoded number of the row", () => {
  const option = buildOption(
    { view: { echarts: { series: [{ type: "bar", label: { formatter: "$fmt:money" } }] } } },
    ctx([]),
  ) as { series: { label: { formatter: (p: unknown) => string } }[] };
  const label = option.series[0]?.label.formatter;
  const row = { leaf: "Food", amount: 12345.4 };
  const names = ["leaf", "amount"];
  // A horizontal bar encodes the amount on x, a vertical one on y, a pie as value.
  assert.equal(
    label?.({ value: row, encode: { x: [1], y: [0] }, dimensionNames: names }),
    "12,345 UAH",
  );
  assert.equal(
    label?.({ value: row, encode: { x: [0], y: [1] }, dimensionNames: names }),
    "12,345 UAH",
  );
  assert.equal(
    label?.({ value: row, encode: { value: [1] }, dimensionNames: names }),
    "12,345 UAH",
  );
  assert.equal(label?.({ value: ["Food", 7], encode: { x: [1], y: [0] } }), "7 UAH");
  // A pie's params have empty dimensionNames: ECharts numbered the row's keys.
  assert.equal(label?.({ value: row, encode: { value: [1] }, dimensionNames: [] }), "12,345 UAH");
});

test("a label template with a formatted column becomes a formatter function", () => {
  const option = buildOption(
    {
      view: {
        echarts: {
          series: [{ type: "pie", label: { formatter: "{b}: {@amount|money} ({d}%)" } }],
          title: { text: "{b} {@amount}" },
        },
      },
    },
    ctx([]),
  ) as {
    series: { label: { formatter: (p: unknown) => string } }[];
    title: { text: unknown };
  };
  const label = option.series[0]?.label.formatter;
  // What ECharts passes a pie label over a dataset of object rows.
  const params = {
    seriesName: "s",
    name: "Housing",
    value: { name: "Housing", amount: 694498.4 },
    encode: { itemName: [0], value: [1] },
    dimensionNames: [],
    percent: 31.2,
  };
  assert.equal(label?.(params), "Housing: 694,498 UAH (31.2%)");
  assert.equal(label?.({ ...params, value: { name: "Housing" } }), "Housing: — (31.2%)");
  // Without a format, ECharts fills the template itself: the string stays.
  assert.equal(option.title.text, "{b} {@amount}");
});

test("a legend formatter with a formatted column finds the row by the item's name", () => {
  const rows = [
    { name: "Housing", amount: 694498 },
    { name: "Food", amount: 276937 },
  ];
  const option = buildOption(
    { view: { echarts: { legend: { formatter: "{name}: {@amount|money}" } } } },
    ctx(rows),
  ) as { legend: { formatter: (name: string) => string } };
  // ECharts calls a legend formatter with the name alone.
  assert.equal(option.legend.formatter("Food"), "Food: 276,937 UAH");
  assert.equal(option.legend.formatter("Rent"), "Rent: —");
});

test("seriesFor makes one filtered series per value", () => {
  const option = buildOption(
    {
      view: {
        echarts: {},
        seriesFor: { column: "c", template: { type: "line", encode: { x: "d", y: "v" } } },
      },
    },
    ctx([
      { c: "USD", d: "1", v: 1 },
      { c: "EUR", d: "1", v: 2 },
      { c: "USD", d: "2", v: 3 },
    ]),
  ) as { series: Array<{ name: string; datasetIndex: number }>; dataset: unknown[] };
  assert.deepEqual(
    option.series.map((s) => [s.name, s.datasetIndex]),
    [
      ["USD", 1],
      ["EUR", 2],
    ],
  );
  assert.equal(option.dataset.length, 3);
});

test("sankey rows become nodes and links", () => {
  const option = buildOption(
    {
      view: {
        echarts: { series: [{ type: "sankey", encode: { source: "s", target: "t", value: "v" } }] },
      },
    },
    ctx([
      { s: "Income:Salary", t: "Income", v: 10 },
      { s: "Income", t: "Expenses:Food", v: 4 },
    ]),
  ) as { series: Array<{ data: unknown; links: unknown; encode?: unknown }> };
  assert.deepEqual(option.series[0]?.data, [
    { name: "Income:Salary" },
    { name: "Income" },
    { name: "Expenses:Food" },
  ]);
  assert.deepEqual(option.series[0]?.links, [
    { source: "Income:Salary", target: "Income", value: 10 },
    { source: "Income", target: "Expenses:Food", value: 4 },
  ]);
  assert.equal(option.series[0]?.encode, undefined);
});

test("sunburst rows with account paths become a tree", () => {
  const option = buildOption(
    { view: { echarts: { series: [{ type: "sunburst", encode: { path: "a", value: "v" } }] } } },
    ctx([
      { a: "Expenses:Food:Groceries", v: 3 },
      { a: "Expenses:Food:Restaurants", v: 1 },
      { a: "Expenses:Rent", v: 5 },
    ]),
  ) as { series: Array<{ data: unknown }> };
  assert.deepEqual(option.series[0]?.data, [
    {
      name: "Expenses",
      children: [
        {
          name: "Food",
          children: [
            { name: "Groceries", value: 3 },
            { name: "Restaurants", value: 1 },
          ],
        },
        { name: "Rent", value: 5 },
      ],
    },
  ]);
});

test("a definition held in reactive state (a Proxy) can be rendered", () => {
  const echarts = new Proxy({ title: { text: "{{last.x}}" } }, {});
  const option = buildOption({ view: { echarts } }, ctx([{ x: 1 }]));
  assert.deepEqual(option.title, { text: "1" });
});

test("the selected row is shaded on the x axis of the first series", () => {
  const option = buildOption(
    {
      view: {
        echarts: {
          series: [
            { type: "bar", encode: { x: "start", y: "n" } },
            { type: "bar", encode: { x: "start", y: "m" } },
          ],
        },
      },
    },
    { ...ctx([{ start: "2025-01-01" }, { start: "2025-02-01" }]), selected: 1 },
  ) as { series: Array<{ markArea?: { data: unknown } }> };
  assert.deepEqual(option.series[0]?.markArea?.data, [
    [{ xAxis: "2025-02-01" }, { xAxis: "2025-02-01" }],
  ]);
  assert.equal(option.series[1]?.markArea, undefined);
});

test("{{repeat}} is the copy's value, and templates read the copy's rows", () => {
  const context = { ...ctx([{ currency: "UAH", rate: 41 }]), repeat: "USD" };
  assert.equal(fillTemplates("{{repeat}} in {{last.currency}}", context), "USD in UAH");
  assert.equal(fillTemplates("{{repeat}}", ctx([])), "—");
});

// FEEDBACK(task2): see tasks/task2/ai/37-feedback-focus-band-after-resize.md
test("a shaded row on a category axis gets a tick per category, so the band fits its bar at any width", () => {
  const draw = (xAxis: Record<string, unknown>) =>
    buildOption(
      { view: { echarts: { xAxis, series: [{ type: "bar", encode: { x: "start", y: "n" } }] } } },
      { ...ctx([{ start: "2025-01-01" }, { start: "2025-02-01" }]), selected: 1 },
    ) as { xAxis: { axisTick?: unknown } };
  assert.deepEqual(draw({ type: "category" }).xAxis.axisTick, { interval: 0 });
  assert.deepEqual(draw({ axisTick: { show: false, interval: 2 } }).xAxis.axisTick, {
    show: false,
    interval: 2,
  });
  assert.equal(draw({ type: "time" }).xAxis.axisTick, undefined);
});
