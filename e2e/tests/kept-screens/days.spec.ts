import {
  addCalendarDays,
  currentInstant,
  zonedDateString,
} from "@haccp/shared";
import { expect, test, type Page } from "@playwright/test";
import {
  CLEANING_CHECK_NAME,
  FRIDGE_CHECK_NAME,
} from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import {
  dateRangeTrigger,
  openDateRange,
  recordsSearch,
} from "../../support/records.js";
import {
  ensurePending,
  openCheck,
  type ScheduledTodayItem,
} from "../../support/today.js";

/** Every e2e organization keeps the default zone. */
const TIME_ZONE = "Europe/Sofia";
const DASHBOARD = `${LOCALE_PREFIX}/dashboard`;

const today = () => zonedDateString(currentInstant(), TIME_ZONE);

async function goTo(page: Page, name: "Today" | "Records") {
  await page.getByRole("link", { name, exact: true }).click();
  await page.waitForURL(
    `**${DASHBOARD}${name === "Records" ? "/records" : ""}`,
  );
}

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
  await page.goto(DASHBOARD);
  await expect(page.getByTestId("today-check-row").first()).toBeVisible();
  await page.getByTestId("date-nav-previous").first().click();
  expect(await shownDay(page)).toBe(addCalendarDays(today(), -1));

  await goTo(page, "Records");
  await goTo(page, "Today");

  expect(await shownDay(page)).toBe(today());
});

test("an unsaved temperature and a search stay", async ({ page }) => {
  await page.goto(DASHBOARD);
  const item = await ensurePending(page, FRIDGE_CHECK_NAME);
  await (await reading(page, item)).fill("4.2");

  await goTo(page, "Records");
  await recordsSearch(page).fill(CLEANING_CHECK_NAME);
  await goTo(page, "Today");
  await expect(await reading(page, item)).toHaveValue("4.2");

  // Another day and back: what was typed belongs to its own day.
  await page.getByTestId("date-nav-previous").first().click();
  await goTo(page, "Records");
  await expect(recordsSearch(page)).toHaveValue(CLEANING_CHECK_NAME);
  await goTo(page, "Today");
  await expect(await reading(page, item)).toHaveValue("4.2");
});

test("a device whose clock is a day ahead still opens on the right day", async ({
  page,
}) => {
  await page.clock.install({
    time: currentInstant().add({ hours: 24 }).epochMilliseconds,
  });
  await page.goto(`${DASHBOARD}/records`);
  await openDateRange(page);
  await expect(page.locator('td[data-selected="true"]').last()).toHaveAttribute(
    "data-day",
    today(),
  );
  await page.keyboard.press("Escape");

  await page.goto(DASHBOARD);
  expect(await shownDay(page)).toBe(today());
});

test.describe("past midnight", () => {
  /** Only the browser moves on, so a test returns with Back: a link would ask the server. */
  async function passMidnight(page: Page) {
    const tomorrow = Temporal.PlainDate.from(today()).add({ days: 1 });
    await page.clock.setSystemTime(
      tomorrow.toZonedDateTime({ timeZone: TIME_ZONE, plainTime: "00:01" })
        .epochMilliseconds,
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
      if ((url.searchParams.get("dateTo") ?? "") > today()) {
        url.searchParams.set("dateTo", today());
      }
      return route.continue({ url: url.toString() });
    });
    await page.clock.install({ time: currentInstant().epochMilliseconds });
    await page.goto(`${DASHBOARD}/records`);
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
    await page.waitForURL(`**${DASHBOARD}/records`);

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
