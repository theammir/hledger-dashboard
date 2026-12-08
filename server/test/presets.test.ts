import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, test } from "node:test";
import { runWidgetQuery } from "../src/app/widgets.ts";
import type { Deps } from "../src/ports/deps.ts";
import { PRESETS } from "../src/presets/widgets.ts";
import { createTestDeps } from "./support/deps.ts";

let deps: Deps;
const ids = new Map<string, string>();
before(async () => {
  deps = await createTestDeps();
  const widgets = await deps.state.listWidgets();
  for (const [i, preset] of PRESETS.entries()) ids.set(preset.key, widgets[i]?.id ?? "");
});
const year2025 = { from: "2025-01-01", to: "2025-12-31", interval: "month" as const };

test("AC1: every preset returns rows on the fixture journal", async () => {
  for (const preset of PRESETS) {
    const { rows } = await runWidgetQuery(deps, ids.get(preset.key) ?? "", year2025);
    assert.ok(rows.length > 0, preset.key);
  }
});

test("net worth and invested at year end match hledger -X", async () => {
  const { rows } = await runWidgetQuery(deps, ids.get("netWorth") ?? "", year2025);
  const last = rows.at(-1) as { date: string; net_worth: number; invested: number; owed: number };
  assert.equal(last.date, "2025-12-31");
  const total = (query: string) => {
    const out = execFileSync(
      "hledger",
      [
        "-f",
        deps.repo.mainFile(),
        "bal",
        query,
        "-H",
        "--value=end,UAH",
        "-e",
        "2026-01-01",
        "-O",
        "csv",
        "--layout=bare",
      ],
      { encoding: "utf8" },
    );
    const lastLine = out.trim().split("\n").at(-1) ?? "";
    return Number(lastLine.split(",").at(-1)?.replaceAll('"', ""));
  };
  assert.ok(Math.abs(last.net_worth - total("^(Assets|Liabilities)(:|$)")) < 0.01);
  assert.ok(Math.abs(last.invested - total("^Assets:Invest(:|$)")) < 0.01);
  assert.ok(last.owed >= 0);
});

test("savings rate and expense rate add up to 1 in every period", async () => {
  const cash = await runWidgetQuery(deps, ids.get("cashflow") ?? "", year2025);
  const savings = await runWidgetQuery(deps, ids.get("savingsRate") ?? "", {
    ...year2025,
    window: "inherit",
  });
  cash.rows.forEach((row, i) => {
    const sum = Number(row.expense_rate) + Number(savings.rows[i]?.rate);
    assert.ok(Math.abs(sum - 1) < 0.002, `${row.period}: ${sum}`);
  });
});

test("a range without transactions gives null ratios, not errors", async () => {
  const empty = { from: "2030-01-01", to: "2030-03-31", interval: "month" as const };
  const stats = await runWidgetQuery(deps, ids.get("stats") ?? "", empty);
  assert.deepEqual(stats.rows, [{ txns: 0, unresolved: 0, first: null, last: null }]);
  const cash = await runWidgetQuery(deps, ids.get("cashflow") ?? "", empty);
  assert.equal(cash.rows[0]?.expense_rate, null);
});

test("drill-down narrows the spending breakdown", async () => {
  const top = await runWidgetQuery(deps, ids.get("spending") ?? "", year2025);
  assert.ok(top.rows.some((r) => r.account === "Expenses:Food" && r.has_children === true));
  const food = await runWidgetQuery(deps, ids.get("spending") ?? "", {
    ...year2025,
    params: { prefix: "Expenses:Food" },
  });
  assert.deepEqual(food.rows.map((r) => r.leaf).sort(), ["Groceries", "Restaurants"]);
});
