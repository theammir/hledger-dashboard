// E1 (tasks/task3/spec.md): the dashboard draws, a pie drills down and back, and the
// main currency switches.
import type { Locator, Page } from "@playwright/test";
import { type ApiHelper, expect, test } from "./fixtures.ts";

const tile = (page: Page, title: RegExp) =>
  page.locator(".tile").filter({ has: page.locator("h3", { hasText: title }) });

/** Clicks the pie of the Spending tile just clockwise of 12 o'clock: its largest slice. */
async function clickLargestSlice(spending: Locator) {
  const canvas = spending.locator("canvas").first();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("the Spending chart has no canvas");
  // The preset puts the pie at 26% / 50% with radii 30%–60% of half the shorter side.
  const cx = box.width * 0.26;
  const cy = box.height * 0.5;
  const r = (Math.min(box.width, box.height) / 2) * 0.45;
  const angle = (10 * Math.PI) / 180;
  await canvas.click({ position: { x: cx + r * Math.sin(angle), y: cy - r * Math.cos(angle) } });
}

// Specs share one server; another may have left a different main currency.
test.beforeEach(async ({ api }) => {
  const { settings } = await api.get("/dashboard");
  if (settings.mainCurrency === "UAH") return;
  const reset = await api.put("/settings/main-currency", {
    currency: "UAH",
    version: settings.version,
  });
  expect(reset.status()).toBe(200);
});

interface Row {
  account: string;
  leaf: string;
  amount: number;
}

/** The id of the preset Spending widget, and a wait for the rows the page loads for it. */
async function spendingRows(page: Page, api: ApiHelper): Promise<() => Promise<Row[]>> {
  const { widgets } = await api.get("/dashboard");
  const id = widgets.find(
    (w: { definition: { title: string } }) => w.definition.title === "Spending",
  ).id;
  const response = page.waitForResponse(
    (r) => r.url().endsWith(`/api/widgets/${id}/data`) && r.ok(),
  );
  return async () => (await (await response).json()).rows;
}

test("the dashboard draws every tile of the open sections, each with data", async ({
  page,
  api,
}) => {
  const { sections, widgets } = await api.get("/dashboard");
  const open = new Set(
    sections.filter((s: { collapsed: boolean }) => !s.collapsed).map((s: { id: string }) => s.id),
  );
  const expected = widgets.filter((w: { sectionId: string }) => open.has(w.sectionId)).length;
  expect(expected).toBeGreaterThan(0);

  await page.goto("/");
  await page.waitForLoadState("networkidle");
  // A tile's title is filled in once its rows are loaded; a repeated widget may
  // draw more than one tile.
  const titled = page.locator(".tile h3").filter({ hasText: /\S/ });
  await expect.poll(() => titled.count()).toBeGreaterThanOrEqual(expected);
  await expect(page.locator(".tile .error")).toHaveCount(0);
  await expect(page.locator(".tile .empty")).toHaveCount(0);
});

test("the largest pie slice drills into its own category, and back returns", async ({
  page,
  api,
}) => {
  const rows = await spendingRows(page, api);
  await page.goto("/");
  const spending = tile(page, /^Spending/);
  await expect(spending.locator("canvas").first()).toBeVisible();
  const [largest] = await rows();
  if (!largest) throw new Error("the Spending widget has no rows");
  await page.waitForLoadState("networkidle");

  await clickLargestSlice(spending);
  await expect(spending.locator("h3")).toContainText("›");
  await expect(spending.locator("h3")).toContainText(largest.leaf);
  await expect(spending.getByRole("button", { name: "← back" })).toBeVisible();

  await spending.getByRole("button", { name: "← back" }).click();
  await expect(spending.locator("h3")).not.toContainText("›");
});

test("switching the main currency saves it and revalues the tiles in it", async ({ page, api }) => {
  const inUah = await spendingRows(page, api);
  await page.goto("/");
  const before = await inUah();
  await page.waitForLoadState("networkidle");

  const inUsd = await spendingRows(page, api);
  await page.getByLabel("Currency").selectOption("USD");
  const after = await inUsd();
  await expect(page.getByLabel("Currency")).toHaveValue("USD");
  expect((await api.get("/dashboard")).settings.mainCurrency).toBe("USD");
  await expect(page.locator(".tile .error")).toHaveCount(0);

  // The same categories, each worth about 40 times less: the fixture's USD rates
  // are 39.46–41.20 UAH. Amounts are rounded to whole units, so only rows large
  // enough for the rounding not to matter are compared.
  expect(after.map((r) => r.account).sort()).toEqual(before.map((r) => r.account).sort());
  const large = after.filter((r) => r.amount >= 100);
  expect(large.length).toBeGreaterThan(0);
  for (const row of large) {
    const uah = before.find((r) => r.account === row.account)?.amount ?? 0;
    expect(uah / row.amount, row.account).toBeGreaterThan(35);
    expect(uah / row.amount, row.account).toBeLessThan(45);
  }
});
