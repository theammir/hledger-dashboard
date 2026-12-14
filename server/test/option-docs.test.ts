// The snapshot of ECharts' option reference (ADR 0029), read through its adapter.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createOptionDocs } from "../src/adapters/echarts-docs/option-docs.ts";

const docs = createOptionDocs();

test("the snapshot describes the installed ECharts; after an upgrade run pnpm echarts-docs", () => {
  const require = createRequire(import.meta.url);
  const installed = JSON.parse(readFileSync(require.resolve("echarts/package.json"), "utf8"));
  assert.equal(docs.echarts, installed.version);
});

test("a key has its text, type and default", () => {
  const range = docs.get("calendar.range");
  assert.match(range?.text ?? "", /^Required, range of Calendar coordinates/);
  assert.equal(range?.type, "number | string | Array");
  assert.equal(docs.get("calendar.cellSize")?.default, "20");
  assert.equal(docs.get("calendar.nope"), null);
});

test("a part lists its own keys, and a key the keys under it", () => {
  assert.ok(docs.parts().includes("series-heatmap"));
  assert.ok(docs.parts().includes("visualMap-continuous"));
  const heatmap = docs.children("series-heatmap").map((e) => e.path);
  assert.ok(heatmap.includes("series-heatmap.encode"));
  assert.ok(!heatmap.includes("series-heatmap.label.show"));
  assert.ok(docs.children("series-heatmap.label").some((e) => e.path.endsWith(".show")));
});

test("children are one level below their parent", () => {
  for (const parent of [
    "series-heatmap",
    "series-heatmap.label",
    "calendar",
    "visualMap-continuous",
  ]) {
    const children = docs.children(parent);
    assert.notDeepEqual(children, [], parent);
    for (const { path } of children) {
      assert.ok(path.startsWith(`${parent}.`), path);
      assert.ok(!path.slice(parent.length + 1).includes("."), path);
    }
  }
});
