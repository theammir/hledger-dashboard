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

test("the guide names every series type the view builds from rows itself, as a word", () => {
  const guide = prompt.toLowerCase();
  // A plain substring check would find "graph" in "graphic".
  const missing = Object.keys(SHAPED_SERIES).filter(
    (type) => !new RegExp(`\\b${type}\\b`).test(guide),
  );
  assert.deepEqual(missing, []);
});
