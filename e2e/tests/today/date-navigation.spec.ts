import {
  zonedDateString,
  currentInstant,
  addCalendarDays,
} from "@haccp/shared";
import { expect, test, type Page } from "@playwright/test";
import { CLEANING_CHECK_NAME } from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import { ensurePending, openCheck, todayRow } from "../../support/today.js";

/** Every e2e organization keeps the default zone. */
const ORGANIZATION_TIME_ZONE = "Europe/Sofia";

/** Picks a day before the shown one from the calendar the header's date opens. */
async function pickDaysBack(page: Page, days: number) {
  await page.getByTestId("date-nav-trigger").click();
  const shown = await page
    .locator('td[data-selected="true"]')
    .getAttribute("data-day");
  const day = page.locator(
    `td[data-day="${addCalendarDays(shown!, -days)}"] button`,
  );
  if ((await day.count()) === 0) {
    await page.getByRole("button", { name: /previous month/i }).click();
  }
  await day.click();
}

test("the page itself brings who is signed in and yesterday's checks", async ({
  page,
}) => {
  // Without Clerk's script nothing more can be read, so what shows came with the page.
  await page.route(/clerk\.browser\.js/, (route) => route.abort());
  await page.goto(`${LOCALE_PREFIX}/dashboard`);

  const account = page.locator('[data-sidebar="footer"]');
  await expect(account.getByText("E2E Admin")).toBeVisible();
  await expect(account.getByText("@")).toBeVisible();
  await expect(account.getByRole("img", { name: "E2E Admin" })).toBeVisible();

  await pickDaysBack(page, 1);
  await expect(page.getByTestId("date-nav-trigger")).toContainText("Yesterday");
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
});

test("date navigation settles on the requested day when the fetch is slow", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);

  // The calendar's "Today" button renders only when the view is off today, so its presence is the
  // signal. Check rows are not: which are left to do depends on what earlier journeys did.
  const jumpToToday = page.getByTestId("date-nav-today");

  await page.getByTestId("date-nav-trigger").click();
  await expect(jumpToToday).toBeHidden();
  await page.keyboard.press("Escape");

  // Route interception rather than an API-side delay: no production change, scoped
  // to this test, removable.
  await page.route("**/locations/*/today*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

  await pickDaysBack(page, 2);

  // The date moved while the response was still in flight.
  await page.getByTestId("date-nav-trigger").click();
  await expect(jumpToToday).toBeVisible();

  await page.unroute("**/locations/*/today*");

  // Reloading rather than clicking back through the popover: it animates on the date
  // change and the button detaches mid-click.
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  await page.getByTestId("date-nav-trigger").click();
  await expect(jumpToToday).toBeHidden();
});

test("a tap during a delayed date switch never reaches the previous date's check", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  const item = await ensurePending(page, CLEANING_CHECK_NAME);

  const today = zonedDateString(currentInstant(), ORGANIZATION_TIME_ZONE);
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let heldReads = 0;
  let writes = 0;
  await page.route(/\/locations\/[^/]+\/today(?:[/?]|$)/, async (route) => {
    const request = route.request();
    if (request.method() !== "GET") writes += 1;
    else if (new URL(request.url()).searchParams.get("date") !== today) {
      heldReads += 1;
      await released;
    }
    await route.continue();
  });

  const panel = await openCheck(page, item);
  await panel.getByRole("button", { name: "Cleaned", exact: true }).click();
  const done = panel.getByTestId("inline-done");
  await expect(done).toBeEnabled();
  const row = await todayRow(page, item).boundingBox();
  const button = await done.boundingBox();
  if (!row || !button) throw new Error("The row and Done must be on screen");

  // Yesterday comes with the page; the day before it has to be read.
  await pickDaysBack(page, 2);
  await expect.poll(() => heldReads).toBeGreaterThan(0);

  // That day can't arrive until it is released, so these can't pass by waiting for it.
  await expect(todayRow(page, item)).toBeHidden();
  await expect(done).toBeHidden();
  for (const box of [row, button]) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  await expect(done).toBeHidden();
  expect(writes).toBe(0);

  release();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
