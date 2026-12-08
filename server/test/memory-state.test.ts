import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryState } from "../src/adapters/memory/state.ts";
import { ConflictError, NotFoundError } from "../src/domain/errors.ts";
import { WidgetDefinitionSchema } from "../src/domain/widget.ts";
import { fixedClock } from "./support/clock.ts";

const definition = WidgetDefinitionSchema.parse({
  title: "W",
  query: { sql: "SELECT 1" },
  view: { echarts: {} },
});
const grid = { x: 0, y: 0, w: 4, h: 2 };
const state = () => createMemoryState({ clock: fixedClock("2026-01-15"), defaultCurrency: "UAH" });

test("settings start from the default currency and need the current version", async () => {
  const s = state();
  const initial = await s.getSettings();
  assert.deepEqual(initial, { mainCurrency: "UAH", version: 1 });
  const next = await s.saveSettings({ mainCurrency: "USD" }, 1);
  assert.equal(next.version, 2);
  await assert.rejects(s.saveSettings({ mainCurrency: "EUR" }, 1), ConflictError);
});

test("widgets: versions, stale writes and missing ids", async () => {
  const s = state();
  const w = await s.insertWidget({ definition, grid, origin: "user" });
  assert.equal(w.version, 1);
  assert.match(w.id, /^[0-9a-f-]{36}$/);
  const moved = await s.updateWidget(w.id, { definition, grid: { ...grid, x: 2 } }, 1);
  assert.equal(moved.version, 2);
  await assert.rejects(s.updateWidget(w.id, { definition, grid }, 1), ConflictError);
  await assert.rejects(s.deleteWidget(w.id, 1), ConflictError);
  await s.deleteWidget(w.id, 2);
  await assert.rejects(s.getWidget(w.id), NotFoundError);
});

test("pending prices are deduplicated by (date, base, quote)", async () => {
  const s = state();
  const row = { date: "2026-01-15", base: "USD", quote: "UAH", rate: "41.5" };
  assert.equal(await s.addPendingPrices([row, row]), 1);
  assert.equal(await s.addPendingPrices([{ ...row, rate: "42" }]), 0);
  assert.equal((await s.pendingPrices()).length, 1);
});
