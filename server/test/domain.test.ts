import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildAccountRows } from "../src/domain/accounts.ts";
import { decimalString, multiplyDecimals } from "../src/domain/amount.ts";
import { ValidationError } from "../src/domain/errors.ts";
import { addMonths, resolveWindow, windowFromChoice } from "../src/domain/period.ts";
import { compileRoles, parseAccountsConfig } from "../src/domain/roles.ts";

const config = parseAccountsConfig(
  JSON.parse(readFileSync(new URL("../config/accounts.json", import.meta.url), "utf8")),
);
const rolesOf = compileRoles(config);

test("the author's accounts get the roles from domain.md", () => {
  assert.deepEqual(rolesOf("Assets:Bank:Savings"), ["asset", "cash", "savings"]);
  assert.deepEqual(rolesOf("Assets:Bank:Checking"), ["asset", "cash"]);
  assert.deepEqual(rolesOf("Assets:Cash"), ["asset", "cash"]);
  assert.deepEqual(rolesOf("Assets:Invest:Broker"), ["asset", "invested"]);
  assert.deepEqual(rolesOf("Expenses:Taxes:Income"), ["expense", "tax"]);
  assert.deepEqual(rolesOf("Liabilities:Card"), ["liability"]);
  assert.deepEqual(rolesOf("Income:Salary"), ["income"]);
  assert.deepEqual(rolesOf("Equity:Opening"), []);
  assert.deepEqual(rolesOf("AssetsX"), []);
  assert.deepEqual(rolesOf("assets:cash"), ["asset", "cash"]); // case-insensitive
});

test("the core roles are required", () => {
  assert.throws(
    () => parseAccountsConfig({ defaultCurrency: "UAH", roles: { asset: ["^Assets"] } }),
    ValidationError,
  );
});

test("account rows include every ancestor with leaf, depth and roles", () => {
  const rows = buildAccountRows([{ name: "Assets:Bank:Savings", type: "C" }], rolesOf);
  assert.deepEqual(
    rows.map((r) => [r.name, r.parent, r.leaf, r.depth, r.type, r.roles]),
    [
      ["Assets", null, "Assets", 1, null, ["asset"]],
      ["Assets:Bank", "Assets", "Bank", 2, null, ["asset", "cash"]],
      ["Assets:Bank:Savings", "Assets:Bank", "Savings", 3, "C", ["asset", "cash", "savings"]],
    ],
  );
});

test("decimal strings are exact", () => {
  assert.equal(decimalString(-12345n, 2), "-123.45");
  assert.equal(decimalString(5n, 3), "0.005");
  assert.equal(decimalString(12345678901234567890n, 0), "12345678901234567890");
  assert.equal(decimalString(-5n, 1), "-0.5");
  const cases: [bigint, number, bigint, number, string][] = [
    [3n, 0, 38587n, 2, "1157.61"],
    [3n, 0, 50n, 2, "1.5"], // trailing zero dropped
    [4n, 0, 50n, 2, "2"], // lone dot dropped
    [0n, 0, 50n, 2, "0"],
    [-3n, 0, 50n, 2, "-1.5"],
    [25n, 1, 4n, 1, "1"],
    [25n, 0, 4n, 0, "100"], // zeros of a whole number stay
  ];
  for (const [a, ap, b, bp, expected] of cases) {
    assert.equal(
      multiplyDecimals({ mantissa: a, places: ap }, { mantissa: b, places: bp }),
      expected,
      `${a}e-${ap} × ${b}e-${bp}`,
    );
  }
});

test("windows resolve against the end of the range", () => {
  const range = { from: "2024-01-01", to: "2025-12-31" };
  assert.deepEqual(resolveWindow(range, "inherit"), range);
  assert.deepEqual(resolveWindow(range, "ytd"), { from: "2025-01-01", to: "2025-12-31" });
  assert.deepEqual(resolveWindow(range, { last: "12M" }), { from: "2025-01-01", to: "2025-12-31" });
  assert.deepEqual(resolveWindow(range, { last: "1W" }), { from: "2025-12-25", to: "2025-12-31" });
  assert.deepEqual(resolveWindow(range, { last: "3D" }), { from: "2025-12-29", to: "2025-12-31" });
  assert.deepEqual(resolveWindow(range, { last: "5Y" }), { from: "2021-01-01", to: "2025-12-31" });
  assert.deepEqual(windowFromChoice("1M"), { last: "1M" });
  assert.equal(windowFromChoice("ytd"), "ytd");
  assert.equal(addMonths("2025-03-31", -1), "2025-02-28");
  assert.throws(() => resolveWindow(range, { last: "12X" }), ValidationError);
});
