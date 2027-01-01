import { expect, test, type Page } from "@playwright/test";
import { withApi } from "../../support/api.js";
import {
  CLEANING_CHECK_NAME,
  ensureE2eChecks,
  SCRATCH_TICK_CHECK_NAME,
} from "../../support/checks.js";
import { DASHBOARD_PATH, E2E_PREFIX } from "../../support/env.js";
import { goTo, isLoadedAhead } from "../../support/menu.js";
import { recordRows } from "../../support/records.js";
import { rowByKey } from "../../support/schedules.js";
import {
  doneRow,
  ensurePending,
  openCheck,
  type ScheduledTodayItem,
  waitForOccurrenceRecord,
} from "../../support/today.js";

const RECORDS_LIST = /\/locations\/[^/]+\/records\?/;
const MAIN_ONLY_CHECK = SCRATCH_TICK_CHECK_NAME;

/** Opens an address and waits until the menu has loaded a screen behind it. */
async function openWithAhead(
  page: Page,
  path: string,
  ahead: "Records" | "Checks",
) {
  const loaded = page.waitForResponse(isLoadedAhead(ahead));
  await page.goto(path);
  await (await loaded).finished();
}

async function switchToAnnex(page: Page) {
  await page.getByRole("button", { name: "Location" }).click();
  await page
    .getByRole("menuitemradio", { name: `${E2E_PREFIX} Annex` })
    .click();
}

/** Earlier runs of the day can fill the first page, so these ask for a longer one. */
async function answerRecords(page: Page, delayMs: number) {
  await page.route(RECORDS_LIST, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const url = new URL(route.request().url());
    url.searchParams.set("pageSize", "100");
    await route.continue({ url: url.href });
  });
}

/** Returns the record's id once it is saved. */
async function complete(page: Page, item: ScheduledTodayItem) {
  const panel = await openCheck(page, item);
  const saved = waitForOccurrenceRecord(page, item.occurrenceId, [
    "POST",
    "PUT",
  ]);
  await panel.getByRole("button", { name: "Cleaned", exact: true }).click();
  await panel.getByTestId("inline-done").click();
  const { id } = (await (await saved).json()) as { id: string };
  await expect(doneRow(page, item)).toBeVisible();
  return id;
}

for (const visit of ["first", "second"]) {
  test(`Records never shows a check just done as it was before, on the ${visit} visit`, async ({
    page,
  }) => {
    await page.goto(DASHBOARD_PATH);
    const item = await ensurePending(page, CLEANING_CHECK_NAME);
    await openWithAhead(page, DASHBOARD_PATH, "Records");
    if (visit === "second") {
      await goTo(page, "Records");
      await expect(recordRows(page).first()).toBeVisible();
      await goTo(page, "Today");
    }
    await answerRecords(page, 1500);

    const id = await complete(page, item);
    await goTo(page, "Records");
    await expect(page.getByRole("heading", { name: "Records" })).toBeVisible();
    expect(await recordRows(page).filter({ visible: true }).count()).toBe(0);

    await expect(rowByKey(page, id)).toBeVisible();
    await expect(rowByKey(page, id)).not.toContainText("Voided");
  });
}

test("Records has a check just done ready before it is opened", async ({
  page,
}) => {
  await page.goto(DASHBOARD_PATH);
  const item = await ensurePending(page, CLEANING_CHECK_NAME);
  await openWithAhead(page, DASHBOARD_PATH, "Records");

  await answerRecords(page, 0);
  const id = await complete(page, item);
  // The save's own live message reloads once more.
  await page.waitForTimeout(1500);
  await page.route(RECORDS_LIST, () => {});

  await goTo(page, "Records");
  await expect(rowByKey(page, id)).toBeVisible();
  await expect(rowByKey(page, id)).not.toContainText("Voided");
});

test("after a location change, Checks opens with the new location's", async ({
  page,
}) => {
  await openWithAhead(page, DASHBOARD_PATH, "Checks");
  await withApi(page, ensureE2eChecks);

  await switchToAnnex(page);
  await goTo(page, "Checks");

  await expect(
    page.getByRole("heading", { name: "Checks", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(MAIN_ONLY_CHECK, { exact: true })).toHaveCount(0);
});

test("Back to unsaved edits after a location change elsewhere asks about them", async ({
  page,
}) => {
  await page.goto(DASHBOARD_PATH);
  const { scratchTick } = await withApi(page, ensureE2eChecks);
  await page.goto(`${DASHBOARD_PATH}/checks/${scratchTick}`);
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByRole("textbox", { name: "Name *" }).fill("never saved");

  await goTo(page, "Today");
  await switchToAnnex(page);
  await page.goBack();

  await page
    .getByRole("alertdialog", { name: "Discard your changes?" })
    .getByRole("button", { name: "Keep editing" })
    .click();
  await expect(page.getByRole("textbox", { name: "Name *" })).toHaveValue(
    "never saved",
  );
});

test("Records loaded ahead shows its rows at once when nothing changed", async ({
  page,
}) => {
  await answerRecords(page, 3000);
  await openWithAhead(page, DASHBOARD_PATH, "Records");
  // Joining the live connection says that anything may have changed.
  await page.waitForTimeout(1500);

  await goTo(page, "Records");
  await expect(recordRows(page).first()).toBeVisible({ timeout: 1500 });
});
