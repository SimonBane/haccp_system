import { expect, test, type Page } from "@playwright/test";
import { apiContext } from "../../support/api.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import { ensureE2eForms } from "../../support/forms.js";
import { rowByKey } from "../../support/tasks.js";

const checkSchedulesPath = (formId: string) =>
  `${LOCALE_PREFIX}/dashboard/checks/${formId}?tab=schedule`;

async function scratchFormIds(page: Page) {
  const forms = await ensureE2eForms(await apiContext(page));
  return { tick: forms.scratchTick, reading: forms.scratchReading };
}

async function openNewSchedule(page: Page, formId: string) {
  await page.goto(checkSchedulesPath(formId));
  await page.getByRole("button", { name: "Add schedule" }).first().click();
  await expect(
    page.getByRole("heading", { name: "New schedule" }),
  ).toBeVisible();
}

/** Times come from the shared multi-select: pick each from the list, then close it. */
async function pickTimes(page: Page, times: string[]) {
  const input = page.getByRole("combobox", { name: "Times", exact: true });
  for (const time of times) {
    await input.fill(time);
    await page.getByRole("option", { name: time, exact: true }).click();
  }
  await page.keyboard.press("Escape");
}

/** A schedule joins the check's draft, then saves with the check; the new one is the latest the API returns. */
async function saveAndFindRow(page: Page, formId: string) {
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /^Schedules at / }),
  ).toBeVisible();

  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      response.url().endsWith(`/checks/${formId}`),
  );
  await page.getByTestId("form-builder-submit").click();
  const { schedules } = (await (await saved).json()) as {
    schedules: { id: string; createdAt: string }[];
  };
  const latest = schedules.reduce((a, b) =>
    b.createdAt > a.createdAt ? b : a,
  );
  await expect(page.getByText("Check saved.")).toBeVisible();
  return rowByKey(page, latest.id);
}

/**
 * The schedule editor, opened from a check's Schedule tab: the time window is optional (off means
 * available all day), times are picked from a list, equipment can be added inline, and nothing is
 * saved until the check is.
 */
test.describe("Schedule builder", () => {
  test("a schedule with no window is available any time that day", async ({
    page,
  }) => {
    const { tick } = await scratchFormIds(page);
    await openNewSchedule(page, tick);

    await pickTimes(page, ["08:00"]);
    await expect(page.getByText("1 time a day")).toBeVisible();
    await expect(
      page.getByRole("switch", { name: "Limit when each check can be done" }),
    ).not.toBeChecked();

    const row = await saveAndFindRow(page, tick);
    await expect(row).toContainText("Any time that day");
  });

  test("required parts are listed instead of saving an incomplete schedule", async ({
    page,
  }) => {
    const { tick } = await scratchFormIds(page);
    await openNewSchedule(page, tick);
    await page.getByRole("button", { name: "Done", exact: true }).click();

    await expect(
      page.getByRole("heading", { name: "New schedule" }),
    ).toBeVisible();
    await expect(page.getByText("Add at least one time.")).toBeVisible();
  });

  test("eight evenly spaced times with a window survive an edit", async ({
    page,
  }) => {
    const { reading } = await scratchFormIds(page);
    const equipment = `E2E Inline ${Date.now()}`;
    await openNewSchedule(page, reading);

    await page.getByRole("button", { name: "Add equipment" }).click();
    await page.getByRole("button", { name: "New equipment" }).click();
    await page.getByLabel("Name", { exact: true }).fill(equipment);
    await page.getByRole("button", { name: "Add and select" }).click();
    await expect(page.getByRole("option", { name: equipment })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: `Remove ${equipment}` }),
    ).toBeVisible();

    await pickTimes(page, [
      "08:00",
      "10:00",
      "12:00",
      "14:00",
      "16:00",
      "18:00",
      "20:00",
      "22:00",
    ]);
    await expect(page.getByText("8 times a day")).toBeVisible();

    await page
      .getByRole("switch", { name: "Limit when each check can be done" })
      .click();
    await page
      .getByRole("group", { name: "Opens" })
      .getByRole("button", { name: "30 min" })
      .click();
    await page
      .getByRole("group", { name: "Overdue" })
      .getByRole("button", { name: "1 h" })
      .click();

    const row = await saveAndFindRow(page, reading);
    await expect(row).toContainText("8× · every 2 h, 08:00–22:00");
    await expect(row).toContainText("From 30 min before to 1 h after");

    await row.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByText("8 times a day")).toBeVisible();
    await expect(
      page.getByRole("switch", { name: "Limit when each check can be done" }),
    ).toBeChecked();
  });
});
