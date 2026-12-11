import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../fixtures/journal/", import.meta.url));
const MAIN = join(DIR, "main.journal");
const hledger = (...args: string[]) =>
  execFileSync("hledger", ["-f", MAIN, ...args], { encoding: "utf8" });

test("the test journal passes hledger check and is split into files", () => {
  hledger("check");
  assert.equal(hledger("files").trim().split("\n").length, 5);
});

test("the test journal follows the author's account structure", () => {
  const accounts = hledger("accounts").trim().split("\n");
  for (const name of [
    "Assets:Bank:Checking",
    "Assets:Bank:Savings",
    "Assets:Cash",
    "Assets:Invest:Broker",
    "Liabilities:Card",
    "Income:Salary",
    "Expenses:Taxes:Income",
  ]) {
    assert.ok(accounts.includes(name), name);
  }
  assert.ok(Number(hledger("print", "--pending").match(/^\d{4}-/gm)?.length) > 0);
});

test("the generator is deterministic", () => {
  const out = mkdtempSync(join(tmpdir(), "fixture-"));
  execFileSync("node", [fileURLToPath(new URL("../fixtures/generate.ts", import.meta.url)), out]);
  for (const name of readdirSync(DIR)) {
    assert.equal(
      readFileSync(join(out, name), "utf8"),
      readFileSync(join(DIR, name), "utf8"),
      name,
    );
  }
});
