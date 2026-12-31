import type { TodayCheckItem } from "@haccp/shared";
import { expect, test } from "@playwright/test";
import { json, withApi } from "../../support/api.js";
import {
  clearSchedules,
  defaultLocationId,
  ensureE2eChecks,
  SCRATCH_READING_CHECK_NAME,
} from "../../support/checks.js";
import { DASHBOARD_PATH, E2E_PREFIX } from "../../support/env.js";
import { createSchedule } from "../../support/schedules.js";
import {
  fetchTodayItems,
  openCheck,
  ORGANIZATION_TIME_ZONE,
  upcomingSameDayTimes,
} from "../../support/today.js";

/** Without the live service, an open Today reloads by the clock. */
const NEXT_RELOAD_MS = 61_000;

test("still asks about the last clash when a colleague settles the other", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto(DASHBOARD_PATH);
  await withApi(page, async (api) => {
    const locationId = await defaultLocationId(api);
    const { scratchReading } = await ensureE2eChecks(api);
    await clearSchedules(
      api,
      locationId,
      new Set([SCRATCH_READING_CHECK_NAME]),
    );
    const { items: targets } = await json<{
      items: { id: string; name: string }[];
    }>(api, "get", `/locations/${locationId}/targets`);
    const fridges = [1, 2].map((n) =>
      targets.find(({ name }) => name === `${E2E_PREFIX} Fridge 0${n}`)!,
    );
    const [scheduledTime] = upcomingSameDayTimes(ORGANIZATION_TIME_ZONE);
    const scheduleId = await createSchedule(api, locationId, {
      checkId: scratchReading,
      scheduledTimes: [scheduledTime],
      targets: fridges.map(({ id }) => ({ targetId: id })),
    });
    const readItems = async () =>
      (await fetchTodayItems(api)).filter(
        (item) => item.checkScheduleId === scheduleId,
      );
    const record = (item: TodayCheckItem, temperature: number) =>
      json(
        api,
        item.recordId ? "put" : "post",
        item.recordId
          ? `/locations/${locationId}/today/records/${item.recordId}`
          : `/locations/${locationId}/today/occurrences/${item.occurrenceId}/record`,
        { values: { temperature }, seenRecordedAt: item.completedAt },
      );

    await page.reload();
    const items = await readItems();
    expect(items).toHaveLength(2);
    const panel = await openCheck(page, items[0]);
    const readings = panel.getByRole("textbox");
    await readings.nth(0).fill("2.1");
    await readings.nth(1).fill("2.2");
    await readings.nth(1).blur();

    for (const item of items) await record(item, 3);
    await page.clock.fastForward(NEXT_RELOAD_MS);
    const list = page.getByRole("alertdialog");
    await expect(list.locator("[data-clash-row]")).toHaveCount(2);

    // The colleague corrects one to what was typed here, so only the other still clashes.
    const [first] = await readItems();
    await record(
      first,
      first.targetName === `${E2E_PREFIX} Fridge 01` ? 2.1 : 2.2,
    );
    await page.clock.fastForward(NEXT_RELOAD_MS);

    await expect(page.locator("[data-clash-row]")).toHaveCount(0);
    await expect(page.getByRole("alertdialog")).toBeVisible();

    await clearSchedules(
      api,
      locationId,
      new Set([SCRATCH_READING_CHECK_NAME]),
    );
  });
});
