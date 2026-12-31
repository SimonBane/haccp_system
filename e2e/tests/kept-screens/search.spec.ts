import { expect, test } from "@playwright/test";
import { CLEANING_CHECK_NAME } from "../../support/checks.js";
import { goTo } from "../../support/menu.js";
import {
  RECORDS_PATH,
  recordRows,
  recordsSearch,
} from "../../support/records.js";

test("a search left before it was applied is applied on return", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordRows(page).first()).toBeVisible();

  await recordsSearch(page).fill(CLEANING_CHECK_NAME);
  await goTo(page, "Today");
  await page.goBack();

  await expect(recordsSearch(page)).toHaveValue(CLEANING_CHECK_NAME);
  await expect(
    recordRows(page).filter({ hasNotText: CLEANING_CHECK_NAME }),
  ).toHaveCount(0);
});
