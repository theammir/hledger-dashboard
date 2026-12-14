// Dashboard sections (ADR 0019): presets, moving, and widgets that name a section.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createSections, movedPosition, type Sections } from "../src/app/sections.ts";
import { ConflictError, ValidationError } from "../src/domain/errors.ts";
import type { Section } from "../src/domain/widget.ts";
import type { Deps } from "../src/ports/deps.ts";
import { PRESETS } from "../src/presets/widgets.ts";
import { createTestDeps, testUseCases } from "./support/deps.ts";

let deps: Deps;
let app: Sections;
before(async () => {
  deps = await createTestDeps();
  app = createSections(deps);
});

test("a new dashboard gets exactly the preset sections in order, only the rates one collapsed", async () => {
  const sections = await app.list();
  assert.deepEqual(
    sections.map((s) => [s.title, s.collapsed]),
    [
      ["Overview", false],
      ["Cash flow", false],
      ["Exchange rates", true],
    ],
  );
  const widgets = await deps.state.listWidgets();
  assert.equal(widgets.length, PRESETS.length);
  const ids = new Set(sections.map((s) => s.id));
  for (const w of widgets) assert.ok(ids.has(w.sectionId), `${w.definition.title} has no section`);
  const rates = sections.find((s) => s.title === "Exchange rates");
  assert.deepEqual(
    widgets.filter((w) => w.sectionId === rates?.id).map((w) => w.definition.view.repeat?.column),
    ["commodity"],
  );
});

test("moving writes a position between the new neighbours", () => {
  const at = (id: string, position: number) => ({ id, position }) as Section;
  const list = [at("a", 1), at("b", 2), at("c", 3)];
  assert.equal(movedPosition(list, "c", "up"), 1.5);
  assert.equal(movedPosition(list, "b", "up"), 0);
  assert.equal(movedPosition(list, "a", "up"), 1);
  assert.equal(movedPosition(list, "a", "down"), 2.5);
  assert.equal(movedPosition(list, "b", "down"), 4);
  assert.equal(movedPosition(list, "c", "down"), 3);
});

test("a section moves, renames, and is deleted only when empty", async () => {
  const s = await app.create({ title: " Extra ", collapsed: false });
  assert.equal(s.title, "Extra");
  await assert.rejects(app.create({ title: "", collapsed: false }), ValidationError);
  const up = await app.update(s.id, {
    title: "Extra",
    collapsed: true,
    move: "up",
    version: 1,
  });
  const order = (await app.list()).map((x) => x.id);
  assert.equal(order.indexOf(s.id), order.length - 2);
  assert.equal(up.collapsed, true);

  const w = await testUseCases(deps).widgets.create({
    sectionId: s.id,
    definition: {
      title: "N",
      query: { sql: "SELECT 1 AS n" },
      view: { echarts: { graphic: [{ type: "text", style: { text: "n" } }] } },
    },
    grid: { x: 0, y: 0, w: 4, h: 2 },
  });
  await assert.rejects(app.remove(s.id, up.version), ConflictError);
  await deps.state.deleteWidget(w.id, w.version);
  await app.remove(s.id, up.version);
});

test("a widget must name a section that exists", async () => {
  await assert.rejects(
    testUseCases(deps).widgets.create({
      sectionId: "01a257a2-450d-7f99-a78e-652257c0b66f",
      definition: {
        title: "N",
        query: { sql: "SELECT 1 AS n" },
        view: { echarts: { graphic: [{ type: "text", style: { text: "n" } }] } },
      },
      grid: { x: 0, y: 0, w: 4, h: 2 },
    }),
    ValidationError,
  );
});
