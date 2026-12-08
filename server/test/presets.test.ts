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
const year2025 = { from: "2025-01-01", to: "2025-12-31" };

test("AC1: every preset returns rows on the fixture journal", async () => {
  for (const preset of PRESETS) {
    const { rows } = await runWidgetQuery(deps, ids.get(preset.key) ?? "", year2025);
    assert.ok(rows.length > 0, preset.key);
  }
});

test("exchange rates: one copy per commodity but the main currency, with actual rates", async () => {
  const { rows } = await runWidgetQuery(deps, ids.get("rates") ?? "", year2025);
  const commodities = new Set(rows.map((r) => r.commodity));
  assert.deepEqual([...commodities].sort(), ["EUR", "USD", "VOO"]);
  const usd = rows.filter((r) => r.commodity === "USD").at(-1) as { date: string; rate: number };
  assert.equal(usd.date, "2025-12-31");
  // The fixture's last USD price, 2025-12-15, carried to the end of the year.
  assert.equal(usd.rate, 40.83);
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

test("the savings rate is a running rate whose last point is the rate of the whole range", async () => {
  const cash = await runWidgetQuery(deps, ids.get("cashflow") ?? "", year2025);
  const savings = await runWidgetQuery(deps, ids.get("savingsRate") ?? "", {
    ...year2025,
    window: "inherit",
  });
  assert.equal(savings.rows.length, 365);
  // Per month, spent = expense_rate * earned; the yearly rate needs the sums.
  const months = await deps.cache.query(
    `SELECT sum(value) FILTER (WHERE list_contains(roles, 'income')) AS earned,
            sum(value) FILTER (WHERE list_contains(roles, 'expense')) AS spent
     FROM valued_postings('UAH') WHERE date BETWEEN '2025-01-01' AND '2025-12-31'`,
    {},
  );
  const { earned, spent } = months.rows[0] as { earned: number; spent: number };
  const yearly = (-earned - spent) / -earned;
  assert.ok(Math.abs(Number(savings.rows.at(-1)?.rate) - yearly) < 0.0001);
  assert.equal(cash.rows.length, 12);
});

test("buckets start at the range start, not at the calendar boundary before it", async () => {
  const range = { from: "2025-03-12", to: "2025-05-20" };
  const cash = await runWidgetQuery(deps, ids.get("cashflow") ?? "", range);
  assert.deepEqual(
    cash.rows.map((r) => [r.start, r.end]),
    [
      ["2025-03-12", "2025-03-31"],
      ["2025-04-01", "2025-04-30"],
      ["2025-05-01", "2025-05-20"],
    ],
  );
  const quarters = await runWidgetQuery(deps, ids.get("cashflow") ?? "", {
    ...range,
    bucket: "quarter",
  });
  assert.deepEqual(
    quarters.rows.map((r) => r.start),
    ["2025-03-12", "2025-04-01"],
  );
});

test("net worth per month equals the daily series at month ends", async () => {
  const daily = await runWidgetQuery(deps, ids.get("netWorth") ?? "", year2025);
  const monthly = await runWidgetQuery(deps, ids.get("netWorth") ?? "", {
    ...year2025,
    bucket: "month",
  });
  assert.equal(daily.rows.length, 365);
  assert.equal(monthly.rows.length, 12);
  for (const row of monthly.rows) {
    assert.deepEqual(
      daily.rows.find((d) => d.date === row.date),
      row,
    );
  }
});

test("a range without transactions gives null ratios, not errors", async () => {
  const empty = { from: "2030-01-01", to: "2030-03-31" };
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
