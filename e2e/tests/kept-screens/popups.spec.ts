import { devices, expect, test, type Page } from "@playwright/test";
import {
  CLEANING_CHECK_NAME,
  FRIDGE_CHECK_NAME,
} from "../../support/checks.js";
import { DASHBOARD_PATH, E2E_PREFIX } from "../../support/env.js";
import { goTo } from "../../support/menu.js";
import {
  ensureSubmittedRecord,
  openDateRange,
  RECORDS_PATH,
  recordsSearch,
} from "../../support/records.js";
import { rowByKey } from "../../support/schedules.js";
import { findTodayItem, todayRow } from "../../support/today.js";

const popup = (page: Page) =>
  page.locator(
    ':is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]):visible',
  );

/** From Today, so Back and Forward stay inside the app. */
async function openFromToday(page: Page, name: Parameters<typeof goTo>[1]) {
  await page.goto(DASHBOARD_PATH);
  await goTo(page, name);
}

async function expectClosedAfterLeaving(page: Page) {
  const screen = page.url();
  await expect(popup(page).first()).toBeVisible();

  await page.goBack();
  await page.waitForURL(`**${DASHBOARD_PATH}`);
  await expect(popup(page)).toHaveCount(0);

  await page.goForward();
  await page.waitForURL(screen);
  // Long enough for a pop-up that was still open to be drawn again.
  await page.waitForTimeout(300);
  await expect(popup(page)).toHaveCount(0);
}

test("a half-filled new item closes and starts empty", async ({ page }) => {
  await openFromToday(page, "Equipment & areas");
  const add = page.getByRole("button", { name: "Add", exact: true }).first();
  await add.click();
  const name = page.getByRole("dialog").getByRole("textbox").first();
  await name.fill(`${E2E_PREFIX} half`);

  await expectClosedAfterLeaving(page);

  await add.click();
  await expect(name).toHaveValue("");
});

test("the Records date picker closes, and the search stays", async ({
  page,
}) => {
  await openFromToday(page, "Records");
  await recordsSearch(page).fill(CLEANING_CHECK_NAME);
  await openDateRange(page);

  await expectClosedAfterLeaving(page);

  await expect(recordsSearch(page)).toHaveValue(CLEANING_CHECK_NAME);
});

test("an open record closes", async ({ page }) => {
  await page.goto(DASHBOARD_PATH);
  const recordId = await ensureSubmittedRecord(page, {
    title: CLEANING_CHECK_NAME,
  });
  await openFromToday(page, "Records");
  await recordsSearch(page).fill(CLEANING_CHECK_NAME);
  await rowByKey(page, recordId).click();

  await expectClosedAfterLeaving(page);
});

test("a row's menu closes", async ({ page }) => {
  await openFromToday(page, "Checks");
  await page.locator("main button[aria-haspopup='menu']").last().click();

  await expectClosedAfterLeaving(page);
});

test("the time zone list closes", async ({ page }) => {
  await openFromToday(page, "Organization");
  await page.getByRole("combobox", { name: "Timezone" }).click();

  await expectClosedAfterLeaving(page);
});

test("a started entry is gone", async ({ page }) => {
  await openFromToday(page, "Records");
  await goTo(page, "Today");
  await page.getByRole("button", { name: "Log an entry" }).click();
  const panel = page.getByRole("heading", { name: "Log an entry" });
  await expect(panel).toBeVisible();

  await page.goBack();
  await page.waitForURL(`**${RECORDS_PATH}`);
  await page.goForward();
  await page.waitForURL(`**${DASHBOARD_PATH}`);

  await expect(page.getByTestId("today-check-row").first()).toBeVisible();
  await expect(panel).toBeHidden();
});

test.describe("on a phone", () => {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } =
    devices["Pixel 7"];
  test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });

  test("Today's check sheet closes", async ({ page }) => {
    await page.goto(DASHBOARD_PATH);
    const item = await findTodayItem(page, FRIDGE_CHECK_NAME);
    await page.goto(RECORDS_PATH);
    await page.getByRole("button", { name: "Open navigation" }).click();
    await goTo(page, "Today");
    await expect(popup(page)).toHaveCount(0);
    await todayRow(page, item).click();
    await expect(popup(page).first()).toBeVisible();

    await page.goBack();
    await page.waitForURL(`**${RECORDS_PATH}`);
    await expect(popup(page)).toHaveCount(0);
    await page.goForward();
    await page.waitForURL(`**${DASHBOARD_PATH}`);
    await page.waitForTimeout(300);
    await expect(popup(page)).toHaveCount(0);
  });
});
