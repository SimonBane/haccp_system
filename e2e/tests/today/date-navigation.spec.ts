import { zonedDateString } from "@haccp/shared";
import { expect, test, type Page } from "@playwright/test";
import { CLEANING_CHECK_NAME } from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import { ensurePending, openCheck, todayRow } from "../../support/today.js";

/** Every e2e organization keeps the default zone. */
const ORGANIZATION_TIME_ZONE = "Europe/Sofia";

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

test("a tap during a delayed date switch never reaches the previous date's check", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  const item = await ensurePending(page, CLEANING_CHECK_NAME);

  const today = zonedDateString(new Date(), ORGANIZATION_TIME_ZONE);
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

  // Today loads yesterday in advance, so a reload holds that read before the switch needs it.
  await page.reload();
  await expect.poll(() => heldReads).toBeGreaterThan(0);

  const panel = await openCheck(page, item);
  await panel.getByRole("button", { name: "Cleaned", exact: true }).click();
  const done = panel.getByTestId("inline-done");
  await expect(done).toBeEnabled();
  const row = await todayRow(page, item).boundingBox();
  const button = await done.boundingBox();
  if (!row || !button) throw new Error("The row and Done must be on screen");

  await pickPreviousDay(page);

  // Yesterday can't arrive until it is released, so these can't pass by waiting for it.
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
