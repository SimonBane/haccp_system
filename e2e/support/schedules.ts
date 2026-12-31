import type { APIRequestContext, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { addSchedule } from "./checks.js";
import { fetchTodayItems, type ScheduledTodayItem } from "./today.js";

export const EVERY_DAY = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

/** A schedule a journey makes for itself, every day unless the body says otherwise; returns its id. */
export async function createSchedule(
  api: APIRequestContext,
  locationId: string,
  body: { checkId: string } & Record<string, unknown>,
): Promise<string> {
  const { checkId, ...schedule } = body;
  return addSchedule(api, locationId, checkId, {
    weekdays: EVERY_DAY,
    ...schedule,
  });
}

/** Schedules of one check share its name, so a journey finds its own by schedule id. */
export async function todayItemForSchedule(
  api: APIRequestContext,
  scheduleId: string,
): Promise<ScheduledTodayItem> {
  const item = (await fetchTodayItems(api)).find(
    (entry) => entry.checkScheduleId === scheduleId,
  );
  expect(item, `Today has no check for schedule ${scheduleId}`).toBeDefined();
  return item!;
}

/** A table row or mobile card by its row id. */
export function rowByKey(page: Page, key: string) {
  return page.locator(`[data-row-key="${key}"]`);
}
