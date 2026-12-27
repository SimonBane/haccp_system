import { expect, test } from "@playwright/test";
import { E2E_PREFIX, LOCALE_PREFIX } from "../../support/env.js";

test("typing in the locations search filters the list", async ({ page }) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard/organization/locations`);

  const rows = page.locator("tbody tr[data-row-key]");
  await expect(rows.nth(1)).toBeVisible();
  const total = await rows.count();

  // Key by key: every keystroke re-renders the table while the search is still pending.
  const search = page.getByRole("main").getByRole("textbox");
  await search.pressSequentially("annex", { delay: 50 });

  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(`${E2E_PREFIX} Annex`);

  await search.clear();
  await expect(rows).toHaveCount(total);
});
