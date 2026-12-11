// E1 (tasks/task3/spec.md): the dashboard draws, a pie drills down and back, and the
// main currency switches.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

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

test("the dashboard draws every tile without an error", async ({ page }) => {
  await page.goto("/");
  await expect(tile(page, /^Spending/)).toBeVisible();
  await expect(
    tile(page, /^Spending/)
      .locator("canvas")
      .first(),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".tile .error")).toHaveCount(0);
});

test("a pie slice drills into its category, and back returns", async ({ page }) => {
  await page.goto("/");
  const spending = tile(page, /^Spending/);
  await expect(spending.locator("canvas").first()).toBeVisible();
  await page.waitForLoadState("networkidle");

  await clickLargestSlice(spending);
  await expect(spending.locator("h3")).toContainText("›");
  await expect(spending.getByRole("button", { name: "← back" })).toBeVisible();

  await spending.getByRole("button", { name: "← back" }).click();
  await expect(spending.locator("h3")).not.toContainText("›");
});

test("switching the main currency saves it and redraws the tiles", async ({ page, api }) => {
  await page.goto("/");
  await expect(tile(page, /^Spending/)).toBeVisible();
  await page.waitForLoadState("networkidle");

  const redraws = page.waitForResponse(
    (response) => /\/api\/widgets\/[^/]+\/data$/.test(response.url()) && response.ok(),
  );
  await page.getByLabel("Currency").selectOption("USD");
  await redraws;
  await expect(page.getByLabel("Currency")).toHaveValue("USD");
  expect((await api.get("/dashboard")).settings.mainCurrency).toBe("USD");
  await expect(page.locator(".tile .error")).toHaveCount(0);
});
