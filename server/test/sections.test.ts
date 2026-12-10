// Dashboard sections (ADR 0019): presets, moving, and widgets that name a section.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import {
  createSection,
  deleteSection,
  listSections,
  movedPosition,
  updateSection,
} from "../src/app/sections.ts";
import { createWidget } from "../src/app/widgets.ts";
import { ConflictError, ValidationError } from "../src/domain/errors.ts";
import type { Section } from "../src/domain/widget.ts";
import type { Deps } from "../src/ports/deps.ts";
import { PRESET_SECTIONS, PRESETS } from "../src/presets/widgets.ts";
import { createTestDeps } from "./support/deps.ts";

let deps: Deps;
before(async () => {
  deps = await createTestDeps();
});

test("a new dashboard gets the preset sections, the rates one collapsed", async () => {
  const sections = await listSections(deps);
  assert.deepEqual(
    sections.slice(0, 3).map((s) => [s.title, s.collapsed]),
    PRESET_SECTIONS.map((s) => [s.title, s.collapsed]),
  );
  const rates = sections.find((s) => s.title === "Exchange rates");
  const inRates = (await deps.state.listWidgets()).filter((w) => w.sectionId === rates?.id);
  assert.deepEqual(
    inRates.map((w) => w.definition.view.repeat?.column),
    ["commodity"],
  );
  assert.equal((await deps.state.listWidgets()).length, PRESETS.length);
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
  const s = await createSection(deps, { title: " Extra ", collapsed: false });
  assert.equal(s.title, "Extra");
  await assert.rejects(createSection(deps, { title: "", collapsed: false }), ValidationError);
  const up = await updateSection(deps, s.id, {
    title: "Extra",
    collapsed: true,
    move: "up",
    version: 1,
  });
  const order = (await listSections(deps)).map((x) => x.id);
  assert.equal(order.indexOf(s.id), order.length - 2);
  assert.equal(up.collapsed, true);

  const w = await createWidget(deps, {
    sectionId: s.id,
    definition: {
      title: "N",
      query: { sql: "SELECT 1 AS n" },
      view: { echarts: { graphic: [{ type: "text", style: { text: "n" } }] } },
    },
    grid: { x: 0, y: 0, w: 4, h: 2 },
  });
  await assert.rejects(deleteSection(deps, s.id, up.version), ConflictError);
  await deps.state.deleteWidget(w.id, w.version);
  await deleteSection(deps, s.id, up.version);
});

test("a widget must name a section that exists", async () => {
  await assert.rejects(
    createWidget(deps, {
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
