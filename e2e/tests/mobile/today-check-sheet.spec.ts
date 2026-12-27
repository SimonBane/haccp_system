import { expect, test } from "@playwright/test";
import { CLEANING_CHECK_NAME } from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import {
  doneRow,
  ensurePending,
  todayRow,
  waitForOccurrenceRecord,
} from "../../support/today.js";

test("a check opens in a sheet on a phone and is saved from it", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  const item = await ensurePending(page, CLEANING_CHECK_NAME);

  await todayRow(page, item).click();
  const sheet = page.getByRole("dialog", { name: item.title });
  await sheet.getByRole("button", { name: "Cleaned", exact: true }).click();
  const saved = waitForOccurrenceRecord(page, item.occurrenceId, [
    "POST",
    "PUT",
  ]);
  await sheet.getByTestId("inline-done").click();
  expect([200, 201]).toContain((await saved).status());

  await expect(sheet).toBeHidden();
  await expect(doneRow(page, item)).toBeVisible();
});
