import { devices, expect, test, type Page } from "@playwright/test";
import {
  CLEANING_CHECK_NAME,
  FRIDGE_CHECK_NAME,
} from "../../support/checks.js";
import { E2E_PREFIX, LOCALE_PREFIX } from "../../support/env.js";
import {
  ensureSubmittedRecord,
  openDateRange,
  recordsSearch,
} from "../../support/records.js";
import { fetchTodayItems, todayRow } from "../../support/today.js";
import { apiContext } from "../../support/api.js";

const DASHBOARD = `${LOCALE_PREFIX}/dashboard`;

const popup = (page: Page) =>
  page.locator(
    ':is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]):visible',
  );

/** Reached through the menu, so Back and Forward stay inside the app. */
async function openFromToday(page: Page, name: string, path: string) {
  await page.goto(DASHBOARD);
  await page.getByRole("link", { name, exact: true }).click();
  await page.waitForURL(`**${DASHBOARD}${path}`);
}

async function expectClosedAfterLeaving(page: Page) {
  const screen = page.url();
  await expect(popup(page).first()).toBeVisible();

  await page.goBack();
  await page.waitForURL(`**${DASHBOARD}`);
  await expect(popup(page)).toHaveCount(0);

  await page.goForward();
  await page.waitForURL(screen);
  // Long enough for a pop-up that was still open to be drawn again.
  await page.waitForTimeout(300);
  await expect(popup(page)).toHaveCount(0);
}

test("a half-filled new item closes and starts empty", async ({ page }) => {
  await openFromToday(page, "Equipment & areas", "/targets");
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
  await openFromToday(page, "Records", "/records");
  await recordsSearch(page).fill(CLEANING_CHECK_NAME);
  await openDateRange(page);

  await expectClosedAfterLeaving(page);

  await expect(recordsSearch(page)).toHaveValue(CLEANING_CHECK_NAME);
});

test("an open record closes", async ({ page }) => {
  await page.goto(DASHBOARD);
  const recordId = await ensureSubmittedRecord(page, {
    title: CLEANING_CHECK_NAME,
  });
  await openFromToday(page, "Records", "/records");
  await recordsSearch(page).fill(CLEANING_CHECK_NAME);
  await page.locator(`tr[data-row-key="${recordId}"]`).click();

  await expectClosedAfterLeaving(page);
});

test("a row's menu closes", async ({ page }) => {
  await openFromToday(page, "Checks", "/checks");
  await page.locator("main button[aria-haspopup='menu']").last().click();

  await expectClosedAfterLeaving(page);
});

test("the time zone list closes", async ({ page }) => {
  await openFromToday(page, "Organization", "/organization");
  await page.getByRole("combobox", { name: "Timezone" }).click();

  await expectClosedAfterLeaving(page);
});

test("a started entry is gone", async ({ page }) => {
  await openFromToday(page, "Records", "/records");
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await page.getByRole("button", { name: "Log an entry" }).click();
  const panel = page.getByRole("heading", { name: "Log an entry" });
  await expect(panel).toBeVisible();

  await page.goBack();
  await page.waitForURL(`**${DASHBOARD}/records`);
  await page.goForward();
  await page.waitForURL(`**${DASHBOARD}`);

  await expect(page.getByTestId("today-check-row").first()).toBeVisible();
  await expect(panel).toBeHidden();
});

test.describe("on a phone", () => {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } =
    devices["Pixel 7"];
  test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });

  test("Today's check sheet closes", async ({ page }) => {
    await page.goto(DASHBOARD);
    const api = await apiContext(page);
    const item = (await fetchTodayItems(api)).find(
      (entry) => entry.title === FRIDGE_CHECK_NAME,
    );
    await api.dispose();
    await page.goto(`${DASHBOARD}/records`);
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("link", { name: "Today", exact: true }).click();
    await page.waitForURL(`**${DASHBOARD}`);
    await expect(popup(page)).toHaveCount(0);
    await todayRow(page, item!).click();
    await expect(popup(page).first()).toBeVisible();

    await page.goBack();
    await page.waitForURL(`**${DASHBOARD}/records`);
    await expect(popup(page)).toHaveCount(0);
    await page.goForward();
    await page.waitForURL(`**${DASHBOARD}`);
    await page.waitForTimeout(300);
    await expect(popup(page)).toHaveCount(0);
  });
});
