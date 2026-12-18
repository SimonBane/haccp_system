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
    const task = await ensurePending(page, CLEANING_CHECK_NAME);
    const panel = await openCheck(page, task);

    // A retry finds the record the failed attempt left, voided by ensurePending.
    const saved = waitForOccurrenceRecord(page, task.occurrenceId, [
      "POST",
      "PUT",
    ]);
    await tick(panel);
    expect([200, 201]).toContain((await saved).status());
    await expect(doneRow(page, task)).toBeVisible();

    // The optimistic patch alone would satisfy the assertion above; only a reload
    // distinguishes a real write, which is the compliance guarantee here.
    await page.reload();
    await expect(doneRow(page, task)).toBeVisible();
  });

  test("recording a temperature survives a reload", async ({ page }) => {
    const task = await ensurePending(page, FRIDGE_CHECK_NAME);
    const panel = await openCheck(page, task);

    const saved = waitForOccurrenceRecord(page, task.occurrenceId, [
      "POST",
      "PUT",
    ]);
    await panel.getByRole("textbox").fill("2");
    await panel.getByTestId("inline-done").click();
    expect([200, 201]).toContain((await saved).status());
    await expect(doneRow(page, task)).toBeVisible();

    await page.reload();
    await expect(doneRow(page, task)).toBeVisible();
  });

  test("a voided check is recorded again through PUT", async ({ page }) => {
    let task = await ensurePending(page, CLEANING_CHECK_NAME);
    if (task.recordState === "none") {
      const panel = await openCheck(page, task);
      const posted = waitForOccurrenceRecord(page, task.occurrenceId, "POST");
      await tick(panel);
      expect((await posted).status()).toBe(201);
      await expect(doneRow(page, task)).toBeVisible();
      task = await ensurePending(page, CLEANING_CHECK_NAME);
    }
    expect(task.recordState).toBe("voided");
    await expect(doneRow(page, task)).toBeHidden();

    const panel = await openCheck(page, task);
    const reactivated = waitForOccurrenceRecord(page, task.occurrenceId, "PUT");
    await tick(panel);
    expect((await reactivated).status()).toBe(200);
    await expect(doneRow(page, task)).toBeVisible();
  });
});
