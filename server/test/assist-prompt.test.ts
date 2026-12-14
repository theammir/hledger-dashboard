// The assistant's guide is prose and can drift from the view it describes
// (server/src/app/assist-prompt.ts). This keeps the parts a model cannot guess.
import assert from "node:assert/strict";
import { test } from "node:test";
import { systemPrompt } from "../src/app/assist-prompt.ts";
import { SHAPED_SERIES } from "../src/view/build-option.ts";

const prompt = systemPrompt({
  columns: "",
  roles: [],
  accounts: [],
  commodities: [],
  mainCurrency: "UAH",
  today: "2026-01-15",
});

// The view builds links or a tree from the rows (SHAPED_SERIES). The guide must name
// each such type in the bullet that gives that shape's encode, not just anywhere:
// a catalogue of series types elsewhere in the prompt also names them.
const SHAPE_ENCODE = { links: "encode {source:", tree: "encode {path:" } as const;

test("the guide names every series type built from rows in the bullet with its shape's encode", () => {
  const bullets = prompt.toLowerCase().split(/\n- /);
  for (const [type, shape] of Object.entries(SHAPED_SERIES)) {
    const bullet = bullets.find((b) => b.includes(SHAPE_ENCODE[shape]));
    assert.ok(bullet, `no bullet gives the encode of ${shape}`);
    assert.match(bullet, new RegExp(`\\b${type}\\b`), `${type} is not named with ${shape}`);
  }
});
