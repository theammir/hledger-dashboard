import assert from "node:assert/strict";
import { test } from "node:test";
import { layout, repeatValues } from "./layout.ts";

const at = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

test("plain widgets keep their stored positions", () => {
  const result = layout([
    { id: "a", grid: at(0, 0, 6, 3), copies: 1 },
    { id: "b", grid: at(6, 0, 6, 3), copies: 1 },
    { id: "c", grid: at(0, 3, 12, 2), copies: 1 },
  ]);
  assert.deepEqual(result.get("a"), [at(0, 0, 6, 3)]);
  assert.deepEqual(result.get("b"), [at(6, 0, 6, 3)]);
  assert.deepEqual(result.get("c"), [at(0, 3, 12, 2)]);
});

test("copies run left to right from x and wrap back to x", () => {
  const result = layout([{ id: "r", grid: at(0, 10, 4, 4), copies: 5 }]);
  assert.deepEqual(result.get("r"), [
    at(0, 10, 4, 4),
    at(4, 10, 4, 4),
    at(8, 10, 4, 4),
    at(0, 14, 4, 4),
    at(4, 14, 4, 4),
  ]);
});

test("a widget below the copies moves down by the rows they add", () => {
  const result = layout([
    { id: "r", grid: at(0, 10, 6, 4), copies: 3 },
    { id: "below", grid: at(0, 14, 12, 3), copies: 1 },
  ]);
  assert.deepEqual(result.get("r")?.at(-1), at(0, 14, 6, 4));
  assert.deepEqual(result.get("below"), [at(0, 18, 12, 3)]);
});

test("a widget beside the first row of copies moves below them", () => {
  const result = layout([
    { id: "r", grid: at(0, 0, 4, 2), copies: 2 },
    { id: "side", grid: at(4, 0, 4, 2), copies: 1 },
  ]);
  assert.deepEqual(result.get("side"), [at(4, 2, 4, 2)]);
});

test("a widget wider than the room left still gets one copy per row", () => {
  const result = layout([{ id: "r", grid: at(8, 0, 6, 2), copies: 2 }]);
  assert.deepEqual(result.get("r"), [at(8, 0, 6, 2), at(8, 2, 6, 2)]);
});

test("a repeated widget with nothing to show keeps one tile", () => {
  assert.deepEqual(layout([{ id: "r", grid: at(0, 0, 4, 2), copies: 0 }]).get("r"), [
    at(0, 0, 4, 2),
  ]);
});

test("repeat values keep their first-seen order and leave out hidden ones", () => {
  const rows = [{ c: "VOO" }, { c: "EUR" }, { c: "VOO" }, { c: "USD" }];
  assert.deepEqual(repeatValues(rows, "c"), ["VOO", "EUR", "USD"]);
  assert.deepEqual(repeatValues(rows, "c", ["EUR"]), ["VOO", "USD"]);
});
