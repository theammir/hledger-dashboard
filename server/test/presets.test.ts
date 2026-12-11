import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, test } from "node:test";
import type { Widgets } from "../src/app/widgets.ts";
import { referencedColumns, WidgetDefinitionSchema } from "../src/domain/widget.ts";
import type { Deps } from "../src/ports/deps.ts";
import { PRESETS } from "../src/presets/widgets.ts";
import { createTestDeps, testUseCases } from "./support/deps.ts";

let deps: Deps;
let widgets: Widgets;
const ids = new Map<string, string>();
before(async () => {
  deps = await createTestDeps();
  widgets = testUseCases(deps).widgets;
  const saved = await deps.state.listWidgets();
  for (const [i, preset] of PRESETS.entries()) ids.set(preset.key, saved[i]?.id ?? "");
});
const year2025 = { from: "2025-01-01", to: "2025-12-31" };

test("AC1: every preset returns rows with every column its view reads", async () => {
  for (const preset of PRESETS) {
    const { rows } = await widgets.run(ids.get(preset.key) ?? "", year2025);
    assert.ok(rows.length > 0, preset.key);
    const needed = referencedColumns(WidgetDefinitionSchema.parse(preset.definition));
    const missing = needed.filter((c) => !(c in (rows[0] ?? {})));
    assert.deepEqual(missing, [], preset.key);
  }
});

// hledger's own sum of an account query, as of a date, in UAH.
const hledgerTotal = (query: string, value: string, extra: string[] = []) => {
  const out = execFileSync(
    "hledger",
    [
      "-f",
      deps.repo.mainFile(),
      "bal",
      query,
      `--value=${value},UAH`,
      ...extra,
      "-O",
      "csv",
      "--layout=bare",
    ],
    { encoding: "utf8" },
  );
  const lastLine = out.trim().split("\n").at(-1) ?? "";
  return Number(lastLine.split(",").at(-1)?.replaceAll('"', ""));
};

test("exchange rates: one copy per commodity but the main currency, with actual rates", async () => {
  const { rows } = await widgets.run(ids.get("rates") ?? "", year2025);
  const commodities = new Set(rows.map((r) => r.commodity));
  assert.deepEqual([...commodities].sort(), ["EUR", "USD", "VOO"]);
  const usd = rows.filter((r) => r.commodity === "USD").at(-1) as { date: string; rate: number };
  assert.equal(usd.date, "2025-12-31");
  // The fixture's last USD price, 2025-12-15, carried to the end of the year.
  assert.equal(usd.rate, 40.83);
});

test("net worth, invested and owed at year end match hledger -X", async () => {
  const { rows } = await widgets.run(ids.get("netWorth") ?? "", year2025);
  const last = rows.at(-1) as { date: string; net_worth: number; invested: number; owed: number };
  assert.equal(last.date, "2025-12-31");
  const total = (query: string) => hledgerTotal(query, "end", ["-H", "-e", "2026-01-01"]);
  assert.ok(Math.abs(last.net_worth - total("^(Assets|Liabilities)(:|$)")) < 0.01);
  assert.ok(Math.abs(last.invested - total("^Assets:Invest(:|$)")) < 0.01);
  // Owed is shown as a positive amount; hledger keeps liabilities negative.
  assert.notEqual(last.owed, 0, "the fixture owes on the card at year end");
  assert.ok(Math.abs(last.owed + total("^Liabilities(:|$)")) < 0.01);
});

test("the savings rate is a running rate whose last point is the rate of the whole range", async () => {
  const savings = await widgets.run(ids.get("savingsRate") ?? "", {
    ...year2025,
    window: "inherit",
  });
  assert.equal(savings.rows.length, 365);
  // Each posting is valued on its own date, as hledger's --value=then does.
  const range = ["-b", "2025-01-01", "-e", "2026-01-01"];
  const earned = -hledgerTotal("type:R", "then", range);
  const spent = hledgerTotal("type:X", "then", range);
  const yearly = (earned - spent) / earned;
  assert.ok(Math.abs(Number(savings.rows.at(-1)?.rate) - yearly) < 0.0001);
});

test("buckets start at the range start, not at the calendar boundary before it", async () => {
  const year = await widgets.run(ids.get("cashflow") ?? "", year2025);
  assert.equal(year.rows.length, 12);
  const range = { from: "2025-03-12", to: "2025-05-20" };
  const cash = await widgets.run(ids.get("cashflow") ?? "", range);
  assert.deepEqual(
    cash.rows.map((r) => [r.start, r.end]),
    [
      ["2025-03-12", "2025-03-31"],
      ["2025-04-01", "2025-04-30"],
      ["2025-05-01", "2025-05-20"],
    ],
  );
  const quarters = await widgets.run(ids.get("cashflow") ?? "", {
    ...range,
    bucket: "quarter",
  });
  assert.deepEqual(
    quarters.rows.map((r) => r.start),
    ["2025-03-12", "2025-04-01"],
  );
});

test("net worth per month equals the daily series at month ends", async () => {
  const daily = await widgets.run(ids.get("netWorth") ?? "", year2025);
  const monthly = await widgets.run(ids.get("netWorth") ?? "", {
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
  const stats = await widgets.run(ids.get("stats") ?? "", empty);
  assert.deepEqual(stats.rows, [{ txns: 0, unresolved: 0, first: null, last: null }]);
  const cash = await widgets.run(ids.get("cashflow") ?? "", empty);
  assert.equal(cash.rows[0]?.expense_rate, null);
});

test("drill-down narrows the spending breakdown", async () => {
  const top = await widgets.run(ids.get("spending") ?? "", year2025);
  assert.ok(top.rows.some((r) => r.account === "Expenses:Food" && r.has_children === true));
  const food = await widgets.run(ids.get("spending") ?? "", {
    ...year2025,
    params: { prefix: "Expenses:Food" },
  });
  assert.deepEqual(food.rows.map((r) => r.leaf).sort(), ["Groceries", "Restaurants"]);
});
