import {
  pickDefaultLocation,
  tenantContextResponseSchema,
} from "@haccp/shared";
import { expect, test, type Page } from "@playwright/test";
import { apiContext, json } from "../../support/api.js";
import {
  CLEANING_CHECK_NAME,
  SCRATCH_TICK_CHECK_NAME,
  clearSchedules,
  ensureE2eChecks,
} from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import {
  ensureSubmittedRecord,
  recordsSearch,
  RECORDS_PATH,
} from "../../support/records.js";
import {
  createSchedule,
  todayItemForSchedule,
} from "../../support/schedules.js";
import {
  ensurePending,
  todayRow,
  upcomingSameDayTimes,
} from "../../support/today.js";

const DASHBOARD = `${LOCALE_PREFIX}/dashboard`;

/** Live messages need a service the tests don't have; without one, a screen reloads data this old. */
const TOO_OLD_MS = 31_000;

/** Back shows the kept screen as it was, with nothing new from the server. */
async function leaveFor(page: Page, name: "Today" | "Records") {
  await page.getByRole("link", { name, exact: true }).click();
  await page.waitForURL(`**${name === "Today" ? DASHBOARD : RECORDS_PATH}`);
}

test("a kept Records shows what was recorded meanwhile", async ({ page }) => {
  await page.clock.install();
  await page.goto(DASHBOARD);
  await ensurePending(page, CLEANING_CHECK_NAME);
  await page.goto(RECORDS_PATH);
  await recordsSearch(page).fill(CLEANING_CHECK_NAME);
  await expect(page.locator("tr[data-row-key]").first()).toBeVisible();

  await leaveFor(page, "Today");
  const recordId = await ensureSubmittedRecord(page, {
    title: CLEANING_CHECK_NAME,
  });
  await page.clock.fastForward(TOO_OLD_MS);
  await page.goBack();

  await expect(
    page.locator(`tr[data-row-key="${recordId}"]`),
  ).not.toContainText("Voided");
});

test("a kept Today shows a check an admin scheduled meanwhile", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto(DASHBOARD);
  await expect(page.getByTestId("today-check-row").first()).toBeVisible();

  await leaveFor(page, "Records");
  const api = await apiContext(page);
  try {
    const { scratchTick } = await ensureE2eChecks(api);
    const { organization, locations } = tenantContextResponseSchema.parse(
      await json(api, "get", "/tenant/current"),
    );
    const { id } = pickDefaultLocation(locations);
    const [scheduledTime] = upcomingSameDayTimes(organization.timezone);
    const scheduleId = await createSchedule(api, id, {
      checkId: scratchTick,
      scheduledTimes: [scheduledTime],
      targets: [],
    });
    await page.clock.fastForward(TOO_OLD_MS);
    await page.goBack();

    const item = await todayItemForSchedule(api, scheduleId);
    await expect(todayRow(page, item)).toBeVisible();
    await clearSchedules(api, id, new Set([SCRATCH_TICK_CHECK_NAME]));
  } finally {
    await api.dispose();
  }
});
