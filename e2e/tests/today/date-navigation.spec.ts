import { expect, test, type Page } from "@playwright/test";
import { CLEANING_CHECK_NAME } from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import { ensurePending, openCheck, todayRow } from "../../support/today.js";

/** Picks the day before the shown one from the calendar the header's date opens. */
async function pickPreviousDay(page: Page) {
  await page.getByTestId("date-nav-trigger").click();
  const shown = await page
    .locator('td[data-selected="true"]')
    .getAttribute("data-day");
  const previous = new Date(`${shown}T00:00:00Z`);
  previous.setUTCDate(previous.getUTCDate() - 1);
  // Outside days are shown, so the 1st's previous day is still in this grid.
  await page
    .locator(`td[data-day="${previous.toISOString().slice(0, 10)}"] button`)
    .click();
}

test("date navigation settles on the requested day when the fetch is slow", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);

  // The calendar's "Today" button renders only when the view is off today, so its presence is the
  // signal. Check rows are not: a fully completed day collapses every group, so what
  // is in the DOM depends on what earlier journeys did.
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

  await pickPreviousDay(page);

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

test("a tap during a delayed date switch never writes to the stale date", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  const task = await ensurePending(page, CLEANING_CHECK_NAME);
  // A tick left unsaved: the stale day's Done is what a tap could reach.
  const panel = await openCheck(page, task);
  await panel.getByRole("button", { name: "Cleaned", exact: true }).click();
  const done = panel.getByTestId("inline-done");
  await expect(done).toBeEnabled();

  let writeCount = 0;
  await page.route("**/locations/*/today*", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    } else {
      writeCount += 1;
    }
    await route.continue();
  });

  await pickPreviousDay(page);

  // The new date's fetch is still in flight: the previous date's row and its open check
  // must be gone, so no tap can write against the (now stale) date.
  await expect(todayRow(page, task)).toBeHidden();
  await expect(done).toBeHidden();

  // Outlive the route's own 1500ms delay before checking — unrouting here while
  // that delayed handler invocation is still pending would let Playwright
  // auto-continue it, and the handler's own later `route.continue()` would then
  // throw "Route is already handled!".
  await page.waitForTimeout(1700);

  expect(writeCount).toBe(0);
});
