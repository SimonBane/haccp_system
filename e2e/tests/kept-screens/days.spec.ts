import { addCalendarDays, currentInstant } from "@haccp/shared";
import { expect, test, type Page } from "@playwright/test";
import {
  CLEANING_CHECK_NAME,
  FRIDGE_CHECK_NAME,
} from "../../support/checks.js";
import { DASHBOARD_PATH } from "../../support/env.js";
import { goTo } from "../../support/menu.js";
import {
  dateRangeTrigger,
  openDateRange,
  RECORDS_PATH,
  recordsSearch,
} from "../../support/records.js";
import {
  ensurePending,
  openCheck,
  ORGANIZATION_TIME_ZONE,
  organizationToday,
  type ScheduledTodayItem,
} from "../../support/today.js";

async function shownDay(page: Page): Promise<string | null> {
  await page.getByTestId("date-nav-trigger").click();
  const day = await page
    .locator('td[data-selected="true"]')
    .getAttribute("data-day");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return day;
}

async function reading(page: Page, item: ScheduledTodayItem) {
  const panel = await openCheck(page, item);
  return panel.getByRole("textbox").first();
}

test("Today comes back on the current day", async ({ page }) => {
  await page.goto(DASHBOARD_PATH);
  await expect(page.getByTestId("today-check-row").first()).toBeVisible();
  await page.getByTestId("date-nav-previous").first().click();
  expect(await shownDay(page)).toBe(addCalendarDays(organizationToday(), -1));

  await goTo(page, "Records");
  await goTo(page, "Today");

  expect(await shownDay(page)).toBe(organizationToday());
});

test("an unsaved temperature is dropped, a search stays", async ({ page }) => {
  await page.goto(DASHBOARD_PATH);
  const item = await ensurePending(page, FRIDGE_CHECK_NAME);
  await (await reading(page, item)).fill("4.2");

  await goTo(page, "Records");
  await recordsSearch(page).fill(CLEANING_CHECK_NAME);
  await goTo(page, "Today");
  await expect(await reading(page, item)).toHaveValue("");

  // Also when another day was on screen while leaving.
  await (await reading(page, item)).fill("4.2");
  await page.getByTestId("date-nav-previous").first().click();
  await goTo(page, "Records");
  await expect(recordsSearch(page)).toHaveValue(CLEANING_CHECK_NAME);
  await goTo(page, "Today");
  await expect(await reading(page, item)).toHaveValue("");
});

test("a device whose clock is a day ahead still opens on the right day", async ({
  page,
}) => {
  await page.clock.install({
    time: currentInstant().add({ hours: 24 }).epochMilliseconds,
  });
  await page.goto(RECORDS_PATH);
  await openDateRange(page);
  await expect(page.locator('td[data-selected="true"]').last()).toHaveAttribute(
    "data-day",
    organizationToday(),
  );
  await page.keyboard.press("Escape");

  await page.goto(DASHBOARD_PATH);
  expect(await shownDay(page)).toBe(organizationToday());
});

test.describe("past midnight", () => {
  /** Only the browser moves on, so a test returns with Back: a link would ask the server. */
  async function passMidnight(page: Page) {
    const tomorrow = Temporal.PlainDate.from(organizationToday()).add({
      days: 1,
    });
    await page.clock.setSystemTime(
      tomorrow.toZonedDateTime({
        timeZone: ORGANIZATION_TIME_ZONE,
        plainTime: "00:01",
      }).epochMilliseconds,
    );
    return tomorrow.toString();
  }

  async function lastDay(page: Page) {
    await openDateRange(page);
    const days = page.locator('td[data-selected="true"]');
    await expect(days.first()).toBeVisible();
    return days.last();
  }

  test.beforeEach(async ({ page }) => {
    // The API's own clock stays on today, and it refuses a range that ends later.
    await page.route(/\/records\?/, (route) => {
      const url = new URL(route.request().url());
      if ((url.searchParams.get("dateTo") ?? "") > organizationToday()) {
        url.searchParams.set("dateTo", organizationToday());
      }
      return route.continue({ url: url.toString() });
    });
    await page.clock.install({ time: currentInstant().epochMilliseconds });
    await page.goto(RECORDS_PATH);
    await expect(dateRangeTrigger(page)).toBeVisible();
  });

  test("an untouched range moves on to the new day", async ({ page }) => {
    await goTo(page, "Today");
    const tomorrow = await passMidnight(page);
    await page.goBack();

    await expect(await lastDay(page)).toHaveAttribute("data-day", tomorrow);
    await expect(
      page.locator(`td[data-day="${tomorrow}"] button`),
    ).toBeEnabled();
  });

  test("a Records opened yesterday and no longer kept shows the new day too", async ({
    page,
  }) => {
    // Next keeps three screens; Records is pushed out and comes back as the server first sent it.
    for (const name of ["Today", "Checks", "Equipment & areas", "Employees"]) {
      await page.getByRole("link", { name, exact: true }).click();
      await expect(
        page.getByRole("heading", { level: 1, name }).first(),
      ).toBeVisible();
    }
    const tomorrow = await passMidnight(page);
    for (let step = 0; step < 4; step += 1) await page.goBack();
    await page.waitForURL(`**${RECORDS_PATH}`);

    await expect(await lastDay(page)).toHaveAttribute("data-day", tomorrow);
  });

  test("a chosen range stays", async ({ page }) => {
    await openDateRange(page);
    await page
      .getByRole("button", { name: "Previous month", exact: true })
      .click();
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const chosen = await dateRangeTrigger(page).textContent();

    await goTo(page, "Today");
    await passMidnight(page);
    await page.goBack();

    await expect(dateRangeTrigger(page)).toHaveText(chosen!);
  });
});
