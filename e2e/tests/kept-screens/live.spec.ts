import {
  pickDefaultLocation,
  tenantContextResponseSchema,
} from "@haccp/shared";
import { expect, test } from "@playwright/test";
import { json, withApi } from "../../support/api.js";
import {
  CLEANING_CHECK_NAME,
  SCRATCH_TICK_CHECK_NAME,
  clearSchedules,
  ensureE2eChecks,
} from "../../support/checks.js";
import { DASHBOARD_PATH } from "../../support/env.js";
import { goTo } from "../../support/menu.js";
import {
  ensureSubmittedRecord,
  recordRows,
  recordsSearch,
  RECORDS_PATH,
} from "../../support/records.js";
import {
  createSchedule,
  rowByKey,
  todayItemForSchedule,
} from "../../support/schedules.js";
import {
  ensurePending,
  todayRow,
  upcomingSameDayTimes,
} from "../../support/today.js";

/** Live messages need a service the tests don't have; without one, a screen reloads data this old. */
const TOO_OLD_MS = 31_000;

test("a kept Records shows what was recorded meanwhile", async ({ page }) => {
  await page.clock.install();
  await page.goto(DASHBOARD_PATH);
  await ensurePending(page, CLEANING_CHECK_NAME);
  await page.goto(RECORDS_PATH);
  await recordsSearch(page).fill(CLEANING_CHECK_NAME);
  await expect(recordRows(page).first()).toBeVisible();

  await goTo(page, "Today");
  const recordId = await ensureSubmittedRecord(page, {
    title: CLEANING_CHECK_NAME,
  });
  await page.clock.fastForward(TOO_OLD_MS);
  await page.goBack();

  await expect(rowByKey(page, recordId)).not.toContainText("Voided");
});

test("a kept Today shows a check an admin scheduled meanwhile", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto(DASHBOARD_PATH);
  await expect(page.getByTestId("today-check-row").first()).toBeVisible();

  await goTo(page, "Records");
  await withApi(page, async (api) => {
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
  });
});
