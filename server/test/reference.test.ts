// What the assistant's get_example and echarts_docs tools answer (ADR 0029).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createOptionDocs } from "../src/adapters/echarts-docs/option-docs.ts";
import { createReference } from "../src/app/reference.ts";
import { EXAMPLES } from "../src/presets/examples.ts";

const reference = createReference({ docs: createOptionDocs() });

test("an example comes with the keys of the parts it uses", () => {
  const text = reference.example("calendar");
  assert.match(text, /"coordinateSystem":"calendar"/);
  assert.match(text, /## calendar\n/);
  assert.match(text, /- range \(number \| string \| Array\): Required, range of Calendar/);
  assert.match(text, /## series-heatmap\n/);
  assert.match(text, /use the dashboard's "\$fmt:…" formatters/);
  // Sent again in every later round of the prompt, so it has to stay small.
  assert.ok(text.length < 12_000, `${text.length} characters`);
});

test("an unknown kind lists every kind", () => {
  const reply = reference.example("pyramid");
  assert.match(reply, /^There is no example "pyramid"\. Examples: /);
  const listed = reply
    .replace(/^.*Examples: /, "")
    .replace(/\.?\s*$/, "")
    .split(", ");
  assert.deepEqual(listed.sort(), EXAMPLES.map((e) => e.kind).sort());
});

test("a path gives its full description, written as the option or as the reference", () => {
  for (const path of ["calendar.range", "view.echarts.calendar.range"]) {
    const text = reference.lookup(path);
    assert.match(text, /^# calendar\.range\n\nType: number \| string \| Array\./);
    assert.match(text, /range: \['2017-01-02', '2017-02-23'\]/);
  }
  assert.match(reference.lookup("series.heatmap.encode"), /^# series-heatmap\.encode/);
  assert.match(reference.lookup("series[0].heatmap.label"), /Keys:\n- show/);
});

test("an unknown path lists the keys of the closest one above it", () => {
  assert.match(
    reference.lookup("calendar.ranges"),
    /"calendar.ranges" is not in the reference\. Keys of calendar:\n/,
  );
  assert.match(
    reference.lookup("visualMap"),
    /Parts like "visualMap": visualMap-continuous, visualMap-piecewise/,
  );
});

test("a rejected proposal points to the examples of the kinds it draws", () => {
  const changes = [
    {
      op: "add",
      definition: {
        view: {
          echarts: {
            series: [
              { type: "heatmap", coordinateSystem: "calendar" },
              { type: "bar" },
              { type: "lines" },
            ],
          },
        },
      },
    },
    {
      op: "replace",
      definition: { view: { echarts: {}, seriesFor: { template: { type: "line" } } } },
    },
    { op: "move", widgetId: "w1" },
  ];
  assert.deepEqual(reference.kindsIn(changes), ["calendar", "bar", "line"]);
  assert.deepEqual(reference.kindsIn("nonsense"), []);
});
