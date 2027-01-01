import {
  pickDefaultLocation,
  tenantContextResponseSchema,
  todayResponseSchema,
  zonedDateString,
  zonedMinutesOfDay,
  type TodayCheckItem,
  currentInstant,
} from "@haccp/shared";
import type { APIRequestContext, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { apiContext, json } from "./api.js";

const MINUTES_PER_DAY = 24 * 60;

/** Every e2e organization keeps the default zone. */
export const ORGANIZATION_TIME_ZONE = "Europe/Sofia";

export const organizationToday = () =>
  zonedDateString(currentInstant(), ORGANIZATION_TIME_ZONE);

function formatClock(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Two HH:mm slots still due today. Schedule create skips same-day occurrences
 * whose dueAt is already past createdAt, so 08:00/09:00 vanish after morning.
 */
export function upcomingSameDayTimes(
  timeZone: string,
  now = currentInstant(),
): [string, string] {
  const current = zonedMinutesOfDay(now, timeZone);
  const lastMinute = MINUTES_PER_DAY - 1;
  const first = Math.min(current + 2, lastMinute);
  const second = Math.min(current + 3, lastMinute);

  if (first <= current) {
    throw new Error(
      `Cannot seed same-day Today occurrences: local time in ${timeZone} is ${formatClock(current)}. Reconciliation skips slots whose dueAt is already past schedule.createdAt.`,
    );
  }

  return [formatClock(first), formatClock(second)];
}

/** A scheduled check on Today; its occurrence id is always set. */
export type ScheduledTodayItem = TodayCheckItem & { occurrenceId: string };

function flattenTodayItems(response: {
  sections: {
    morning: TodayCheckItem[];
    afternoon: TodayCheckItem[];
    evening: TodayCheckItem[];
  };
}): ScheduledTodayItem[] {
  return [
    ...response.sections.morning,
    ...response.sections.afternoon,
    ...response.sections.evening,
  ].flatMap((item) =>
    item.occurrenceId === null
      ? []
      : [{ ...item, occurrenceId: item.occurrenceId }],
  );
}

/** Locate Today's stored occurrences — never reconstruct schedule/date/time identities. */
export async function fetchTodayItems(
  api: APIRequestContext,
): Promise<ScheduledTodayItem[]> {
  const tenant = tenantContextResponseSchema.parse(
    await json(api, "get", "/tenant/current"),
  );
  const location = pickDefaultLocation(tenant.locations);
  const date = zonedDateString(currentInstant(), tenant.organization.timezone);
  const today = todayResponseSchema.parse(
    await json(api, "get", `/locations/${location.id}/today?date=${date}`),
  );
  return flattenTodayItems(today);
}

/**
 * A same-day reseed advances a schedule's scheduledTimes, so the old, already-recorded
 * occurrence stays on Today alongside the fresh unrecorded one (reconciliation protects
 * recorded rows — HACCP-16 scenario 19). Prefer the unrecorded match by recordState, not
 * by status: the fresh occurrence's short due window means it may already read "overdue"
 * by the time this runs, but it is still unrecorded and is the one a completion journey wants.
 */
export async function findTodayItem(
  page: Page,
  title: string,
): Promise<ScheduledTodayItem> {
  const api = await apiContext(page);
  try {
    const items = await fetchTodayItems(api);
    const matches = items.filter((entry) => entry.title === title);
    if (matches.length === 0) {
      throw new Error(`Today has no occurrence titled "${title}"`);
    }
    return matches.find((entry) => entry.recordState === "none") ?? matches[0];
  } finally {
    await api.dispose();
  }
}

/** Two schedules of one check share a title, so a row is found by its key: schedule, time and version. */
function rowSelector(item: ScheduledTodayItem): string {
  const key = `${item.checkScheduleId}|${item.scheduledTime}|${item.checkVersionId}`;
  return `[data-testid="today-check-row"][data-row-key="${key}"]`;
}

/** On a first load the server's copy of the list can wait hidden for a moment. */
export function todayRow(page: Page, item: ScheduledTodayItem) {
  return page.locator(rowSelector(item)).filter({ visible: true });
}

/** A row in the Done card: every check it asks for is recorded. */
export function doneRow(page: Page, item: ScheduledTodayItem) {
  return page
    .getByTestId("today-section-done")
    .locator(rowSelector(item))
    .filter({ visible: true });
}

/** Opens a row's check in the panel beside the list (desktop is wide enough for it). */
export async function openCheck(page: Page, item: ScheduledTodayItem) {
  await todayRow(page, item).click();
  const panel = page.getByRole("complementary", { name: item.title });
  await expect(panel).toBeVisible();
  return panel;
}

/** A first record is created against its occurrence; edits and voids address the record itself. */
export function waitForOccurrenceRecord(
  page: Page,
  occurrenceId: string,
  method: "POST" | "PUT" | "DELETE" | ReadonlyArray<"POST" | "PUT" | "DELETE">,
) {
  const methods = new Set(typeof method === "string" ? [method] : method);
  return page.waitForResponse((response) => {
    const requestMethod = response.request().method() as
      | "POST"
      | "PUT"
      | "DELETE";
    if (!methods.has(requestMethod)) return false;

    return requestMethod === "POST"
      ? response.url().includes(`/today/occurrences/${occurrenceId}/record`)
      : response.url().includes("/today/records/");
  });
}

/**
 * The suite runs single-worker against one seeded org (`playwright.config.ts`:
 * `workers: 1`), so completion.spec.ts leaves seeded occurrences completed by
 * the time later specs run. Today has no undo, so void through the API and
 * reload before a test that needs a pending row.
 */
export async function ensurePending(
  page: Page,
  title: string,
): Promise<ScheduledTodayItem> {
  const item = await findTodayItem(page, title);
  if (item.recordState !== "active" || !item.recordId) return item;

  const api = await apiContext(page);
  try {
    const tenant = tenantContextResponseSchema.parse(
      await json(api, "get", "/tenant/current"),
    );
    const location = pickDefaultLocation(tenant.locations);
    await json(
      api,
      "delete",
      `/locations/${location.id}/today/records/${item.recordId}`,
    );
  } finally {
    await api.dispose();
  }

  await page.reload();
  return { ...item, recordState: "voided" };
}
