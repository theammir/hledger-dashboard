import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bindings,
  clickChanges,
  fromQuery,
  resolveRange,
  selectedIndex,
  toQuery,
  withRange,
  withVars,
} from "./state.ts";

const span = { from: "2024-01-03", to: "2025-12-30" };

test("quick ranges resolve against today; all is the journal span", () => {
  const today = "2026-03-15";
  assert.deepEqual(resolveRange("month", today, span), { from: "2026-03-01", to: today });
  assert.deepEqual(resolveRange("last-month", today, span), {
    from: "2026-02-01",
    to: "2026-02-28",
  });
  assert.deepEqual(resolveRange("ytd", today, span), { from: "2026-01-01", to: today });
  assert.deepEqual(resolveRange("last-year", today, span), {
    from: "2025-01-01",
    to: "2025-12-31",
  });
  assert.deepEqual(resolveRange("12m", today, span), { from: "2025-03-16", to: today });
  assert.deepEqual(resolveRange("all", today, span), span);
  assert.deepEqual(resolveRange("last-month", "2026-01-10", null), {
    from: "2025-12-01",
    to: "2025-12-31",
  });
});

test("the query round-trips ranges, range variables and value variables", () => {
  const state = {
    range: { from: "2025-01-01", to: "2025-06-30" },
    vars: { focus: { from: "2025-03-01", to: "2025-03-31" }, account: "Expenses:Food & Drink" },
  };
  assert.deepEqual(fromQuery(toQuery(state)), state);
  assert.deepEqual(fromQuery(toQuery({ range: "ytd", vars: {} })), { range: "ytd", vars: {} });
});

test("each malformed part of the query falls back on its own", () => {
  const cases: [string, unknown][] = [
    ["", { range: "all", vars: {} }],
    ["range=yesterday&v.x=&junk", { range: "all", vars: {} }],
    ["range=bad&v.x=1", { range: "all", vars: { x: "1" } }],
    ["range=2025-01-01..2025-13", { range: "all", vars: {} }],
    ["range=2025-01-01-2025-02-01", { range: "all", vars: {} }],
    ["range=ytd&v.f=2025-01-01..x", { range: "ytd", vars: { f: "2025-01-01..x" } }],
  ];
  for (const [query, expected] of cases) assert.deepEqual(fromQuery(query), expected, query);
});

test("changing the range drops range variables but keeps value variables", () => {
  const state = { range: "all" as const, vars: { focus: { from: "a", to: "b" }, account: "X" } };
  assert.deepEqual(withRange(state, "ytd"), { range: "ytd", vars: { account: "X" } });
  assert.deepEqual(withVars(state, { focus: null, n: 3 }).vars, { account: "X", n: 3 });
});

const follower = {
  query: { sql: "", params: { account: "Expenses", depth: 2 } },
  follows: { range: "focus", values: ["account", "depth"] },
};

test("a follower binds the focus range and its followed values, typed like the defaults", () => {
  const range = { from: "2025-01-01", to: "2025-12-31" };
  assert.deepEqual(bindings(follower, range, {}), { range, params: {}, following: [] });
  const focus = { from: "2025-03-01", to: "2025-03-31" };
  assert.deepEqual(bindings(follower, range, { focus, account: "Expenses:Food", depth: "3" }), {
    range: focus,
    params: { account: "Expenses:Food", depth: 3 },
    following: ["focus", "account", "depth"],
  });
});

const setter = {
  query: { sql: "" },
  interactions: { select: { set: { focus: { from: "start", to: "end" } } } },
};
const rows = [
  { start: "2025-01-01", end: "2025-01-31" },
  { start: "2025-02-01", end: "2025-02-28" },
];

test("a click sets the row's variables; a second click on it clears them", () => {
  const set = clickChanges(setter, rows[1] ?? {}, {});
  assert.deepEqual(set, { focus: { from: "2025-02-01", to: "2025-02-28" } });
  const vars = withVars({ range: "all", vars: {} }, set ?? {}).vars;
  assert.equal(selectedIndex(setter, rows, vars), 1);
  assert.deepEqual(clickChanges(setter, rows[1] ?? {}, vars), { focus: null });
  assert.equal(clickChanges(follower, rows[0] ?? {}, vars), null);
});
