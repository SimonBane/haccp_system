import { expect, test } from "@playwright/test";
import {
  CLEANING_CHECK_NAME,
  FRIDGE_CHECK_NAME,
} from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import {
  ensurePending,
  expandGroup,
  findTodayItem,
  occurrenceRow,
  waitForOccurrenceRecord,
} from "../../support/today.js";

test.describe("Today completions", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${LOCALE_PREFIX}/dashboard`);
  });

  test("completing a check survives a reload", async ({ page }) => {
    const title = CLEANING_CHECK_NAME;
    // A retry of this same test leaves the check completed from the failed
    // attempt, collapsing its group — reset it so the row is there to click.
    const item = await ensurePending(page, title);
    const target = occurrenceRow(page, item.occurrenceId);

    const posted = waitForOccurrenceRecord(page, item.occurrenceId, "POST");
    await target.getByTestId("today-check-activate").click();
    expect((await posted).status()).toBe(201);
    await expect(target).toHaveAttribute("data-completed", "true");

    // The optimistic patch alone would satisfy the assertion above; only a reload
    // distinguishes a real write, which is the compliance guarantee here.
    await page.reload();
    await expandGroup(page, item.scheduledTime);
    await expect(occurrenceRow(page, item.occurrenceId)).toHaveAttribute(
      "data-completed",
      "true",
    );
  });

  test("recording a temperature survives a reload", async ({ page }) => {
    const title = FRIDGE_CHECK_NAME;
    const item = await ensurePending(page, title);
    const target = occurrenceRow(page, item.occurrenceId);

    await target.getByTestId("today-check-activate").click();

    const reading = page.getByTestId("measurement-reading");
    await expect(reading).toBeVisible();
    const posted = waitForOccurrenceRecord(page, item.occurrenceId, "POST");
    await reading.fill("2");
    await page.getByTestId("record-save").click();
    expect((await posted).status()).toBe(201);

    await expect(target).toHaveAttribute("data-completed", "true");

    await page.reload();
    await expandGroup(page, item.scheduledTime);
    await expect(occurrenceRow(page, item.occurrenceId)).toHaveAttribute(
      "data-completed",
      "true",
    );
  });

  test("Undo voids without a reason, then completion reactivates through PUT", async ({
    page,
  }) => {
    const title = CLEANING_CHECK_NAME;
    const item = await findTodayItem(page, title);
    await expandGroup(page, item.scheduledTime);
    const target = occurrenceRow(page, item.occurrenceId);
    await expect(target).toBeVisible();

    // Earlier journeys in this file may already have recorded this occurrence.
    // Unrecorded → POST; voided (after Undo) → PUT. Either yields an active row
    // so the sheet can be opened.
    if ((await target.getAttribute("data-completed")) !== "true") {
      const recorded = waitForOccurrenceRecord(page, item.occurrenceId, [
        "POST",
        "PUT",
      ]);
      await target.getByTestId("today-check-activate").click();
      expect([200, 201]).toContain((await recorded).status());
    }
    await expect(target).toHaveAttribute("data-completed", "true");

    await target.getByTestId("today-check-activate").click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("textbox")).toHaveCount(0);

    const voided = waitForOccurrenceRecord(page, item.occurrenceId, "DELETE");
    await sheet.getByRole("button", { name: "Undo" }).click();
    expect((await voided).status()).toBe(200);
    await expect(target).not.toHaveAttribute("data-completed", "true");
    await expect(sheet).toBeHidden();

    const reactivated = waitForOccurrenceRecord(page, item.occurrenceId, "PUT");
    await target.getByTestId("today-check-activate").click();
    expect((await reactivated).status()).toBe(200);
    await expect(target).toHaveAttribute("data-completed", "true");
  });
});
