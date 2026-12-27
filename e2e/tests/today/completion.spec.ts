import { expect, test, type Locator } from "@playwright/test";
import {
  CLEANING_CHECK_NAME,
  FRIDGE_CHECK_NAME,
} from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import {
  doneRow,
  ensurePending,
  openCheck,
  waitForOccurrenceRecord,
} from "../../support/today.js";

/** Ticks the cleaning check's single row and saves it. */
async function tick(panel: Locator) {
  await panel.getByRole("button", { name: "Cleaned", exact: true }).click();
  await panel.getByTestId("inline-done").click();
}

test.describe("Today completions", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${LOCALE_PREFIX}/dashboard`);
  });

  test("completing a check survives a reload", async ({ page }) => {
    const item = await ensurePending(page, CLEANING_CHECK_NAME);
    const panel = await openCheck(page, item);

    // A retry finds the record the failed attempt left, voided by ensurePending.
    const saved = waitForOccurrenceRecord(page, item.occurrenceId, [
      "POST",
      "PUT",
    ]);
    await tick(panel);
    expect([200, 201]).toContain((await saved).status());
    await expect(doneRow(page, item)).toBeVisible();

    // The optimistic patch alone would satisfy the assertion above; only a reload
    // distinguishes a real write, which is the compliance guarantee here.
    await page.reload();
    await expect(doneRow(page, item)).toBeVisible();
  });

  test("recording a temperature survives a reload", async ({ page }) => {
    const item = await ensurePending(page, FRIDGE_CHECK_NAME);
    const panel = await openCheck(page, item);

    const saved = waitForOccurrenceRecord(page, item.occurrenceId, [
      "POST",
      "PUT",
    ]);
    await panel.getByRole("textbox").fill("2");
    await panel.getByTestId("inline-done").click();
    expect([200, 201]).toContain((await saved).status());
    await expect(doneRow(page, item)).toBeVisible();

    await page.reload();
    await expect(doneRow(page, item)).toBeVisible();
  });

  test("a voided check is recorded again through PUT", async ({ page }) => {
    let item = await ensurePending(page, CLEANING_CHECK_NAME);
    if (item.recordState === "none") {
      const panel = await openCheck(page, item);
      const posted = waitForOccurrenceRecord(page, item.occurrenceId, "POST");
      await tick(panel);
      expect((await posted).status()).toBe(201);
      await expect(doneRow(page, item)).toBeVisible();
      item = await ensurePending(page, CLEANING_CHECK_NAME);
    }
    expect(item.recordState).toBe("voided");
    await expect(doneRow(page, item)).toBeHidden();

    const panel = await openCheck(page, item);
    const reactivated = waitForOccurrenceRecord(page, item.occurrenceId, "PUT");
    await tick(panel);
    expect((await reactivated).status()).toBe(200);
    await expect(doneRow(page, item)).toBeVisible();
  });
});
