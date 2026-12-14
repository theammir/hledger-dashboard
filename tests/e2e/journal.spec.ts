// E2 and E4 (tasks/task3/spec.md): a journal edit saved in the editor reaches the
// remote; a push from elsewhere arrives through Sync now; a save over a file that
// changed since it was opened shows the conflict.
import { expect, test, transaction } from "./fixtures.ts";

test("an edit saved in the editor is pushed, and a push from elsewhere arrives with Sync now", async ({
  page,
  remote,
}) => {
  await page.goto("/#journal");
  const editor = page.locator("textarea");
  await expect(editor).toHaveValue(/Dividends/);

  // The editor opens 2025.journal; add a transaction at its end and save.
  await editor.press("ControlOrMeta+End");
  await editor.pressSequentially(transaction("2025-12-30", "Bakery from the editor", 120));
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/^Saved \(process /)).toBeVisible();
  expect(await remote.read("2025.journal")).toContain("Bakery from the editor");

  // Another device pushes; Sync now brings it in.
  const pushed = await remote.push(
    "2025.journal",
    (content) => content + transaction("2025-12-31", "Coffee from the phone", 80),
    "Coffee, from the phone",
  );
  await page.getByRole("link", { name: "sync" }).click();
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByRole("row", { name: new RegExp(pushed.slice(0, 10)) })).toContainText(
    "ok",
  );

  await page.getByRole("link", { name: "journal" }).click();
  await expect(page.locator("textarea")).toHaveValue(/Coffee from the phone/);
});

test("saving over a file that changed since it was opened shows the conflict", async ({
  page,
  api,
}) => {
  await page.goto("/#journal");
  const editor = page.locator("textarea");
  await expect(editor).toHaveValue(/Dividends/);

  // Another tab saves the same file first.
  const file = await api.get("/journal/files/2025.journal");
  const elsewhere = await api.put(
    "/journal/files/2025.journal",
    { content: file.content + transaction("2025-12-31", "Saved in another tab", 10) },
    { "if-match": file.revision },
  );
  expect(elsewhere.status()).toBe(200);

  await editor.press("ControlOrMeta+End");
  await editor.pressSequentially(transaction("2025-12-31", "Lost edit", 5));
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("The journal changed since you opened it")).toBeVisible();

  // Reload shows the other tab's save, without the edit that was refused.
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(editor).toHaveValue(/Saved in another tab/);
  await expect(editor).not.toHaveValue(/Lost edit/);
});
