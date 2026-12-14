// E3 (tasks/task3/spec.md): a currency added in the journal gets a price source in
// the prices panel, its test fetch and save go through pricehist (faked, ADR 0030),
// and it can then be the main currency.
import { expect, test } from "./fixtures.ts";

test("a new currency gets a price source, and its fetched price values the journal in it", async ({
  page,
  api,
}) => {
  // Declare PLN as a currency in the commodities file, from the editor.
  await page.goto("/#journal");
  await page.getByRole("button", { name: "commodities.journal" }).click();
  const editor = page.locator("textarea");
  await expect(editor).toHaveValue(/kind: currency/);
  await editor.press("ControlOrMeta+End");
  await editor.pressSequentially("\ncommodity 1,000.00 PLN  ; kind: currency\n");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/^Saved \(process /)).toBeVisible();

  // Pick its source in the prices panel, test it, save it.
  await page.getByRole("link", { name: "prices" }).click();
  const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name: /^PLN/ }) });
  await expect(row).toBeVisible();
  const [source, quote] = await row.getByRole("combobox").all();
  await source?.selectOption("yahoo");
  await quote?.selectOption("UAH");
  await row.getByRole("textbox").fill("PLNUAH=X");
  await row.getByRole("button", { name: "Test" }).click();
  await expect(page.locator("code").first()).toHaveText(/^\d{4}-\d{2}-\d{2} \d+\.\d{4}$/);
  await row.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^PLN saved, [1-9]\d* new prices/)).toBeVisible();
  const prices = await api.get("/prices");
  const pln = prices.commodities.find((c: { commodity: string }) => c.commodity === "PLN");
  expect(pln.config).toMatchObject({ source: "yahoo", quote: "UAH", ticker: "PLNUAH=X" });

  // With PLN as the main currency, the fetched price values the journal in it: the
  // rates tile's query gives UAH at 1/15 PLN, the inverse of the fake price of
  // PLNUAH=X (tests/support/fake-pricehist.mjs gives 15 for that ticker). The price
  // history starts a few days ago, as PLN has no postings, so only recent days
  // have a rate.
  await page.getByRole("link", { name: "dashboard" }).click();
  await page.getByLabel("Currency").selectOption("PLN");
  await expect.poll(async () => (await api.get("/dashboard")).settings.mainCurrency).toBe("PLN");
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".tile .error")).toHaveCount(0);

  const { widgets } = await api.get("/dashboard");
  const rates = widgets.find((w: { definition: { title: string } }) =>
    w.definition.title.startsWith("{{repeat}}"),
  );
  const today = new Date();
  const day = (offset: number) =>
    new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  const { rows } = await api.post(`/widgets/${rates.id}/data`, { from: day(-3), to: day(1) });
  const uah = rows.filter((r: { commodity: string }) => r.commodity === "UAH");
  expect(uah.length).toBeGreaterThan(0);
  for (const row of uah) {
    expect(row.currency).toBe("PLN");
    expect(row.rate).toBeCloseTo(1 / 15, 6);
  }
});
