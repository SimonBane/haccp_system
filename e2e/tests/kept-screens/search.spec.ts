import { expect, test } from "@playwright/test";
import { CLEANING_CHECK_NAME } from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import { RECORDS_PATH, recordsSearch } from "../../support/records.js";

test("a search left before it was applied is applied on return", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(page.locator("tr[data-row-key]").first()).toBeVisible();

  await recordsSearch(page).fill(CLEANING_CHECK_NAME);
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await page.waitForURL(`**${LOCALE_PREFIX}/dashboard`);
  await page.goBack();

  await expect(recordsSearch(page)).toHaveValue(CLEANING_CHECK_NAME);
  await expect(
    page
      .locator("tr[data-row-key]")
      .filter({ hasNotText: CLEANING_CHECK_NAME }),
  ).toHaveCount(0);
});
