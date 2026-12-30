import { expect, test } from "@playwright/test";
import { apiContext, json } from "../../support/api.js";
import { ensureE2eChecks } from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import {
  dateRangeTrigger,
  ensureSubmittedRecord,
  filtersMenu,
  hasHorizontalOverflow,
  isRecordsListRequest,
  RECORDS_PATH,
  recordsSearch,
} from "../../support/records.js";
import { createSchedule, rowByKey } from "../../support/schedules.js";

type Tenant = {
  locations: { id: string; isDefault: boolean }[];
};

test("Records renders as a day list on a phone, with no horizontal scroll", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  const api = await apiContext(page);
  const checks = await ensureE2eChecks(api);
  const tenant = await json<Tenant>(api, "get", "/tenant/current");
  const location =
    tenant.locations.find((entry) => entry.isDefault) ?? tenant.locations[0];
  // The day's last slot leads the list, whatever else the database holds.
  const scheduleId = await createSchedule(api, location.id, {
    checkId: checks.scratchTick,
    scheduledTimes: ["23:59"],
    completionOpensBeforeMinutes: 1440,
    completionDueAfterMinutes: null,
  });
  await api.dispose();
  const recordId = await ensureSubmittedRecord(page, { scheduleId });

  await page.goto(RECORDS_PATH);

  // Not by role: the server's table lingers, hidden, until the cards take its place.
  await expect(page.locator("table")).toHaveCount(0);
  await expect(rowByKey(page, recordId)).toBeVisible();
  await expect(dateRangeTrigger(page)).toBeVisible();

  // A phone lists every check: no search box or filter menu.
  await expect(recordsSearch(page)).toHaveCount(0);
  await expect(filtersMenu(page)).toHaveCount(0);
  expect(await hasHorizontalOverflow(page)).toBe(false);

  // The list grows in place rather than paging.
  const showMore = page.getByRole("button", { name: "Show more" });
  if (await showMore.isVisible()) {
    // The first page can reload on its own meanwhile.
    const nextPage = page.waitForRequest(
      (request) =>
        isRecordsListRequest(request) &&
        new URL(request.url()).searchParams.get("page") === "2",
    );
    await showMore.click();
    await nextPage;
  }

  // The print action is an icon-only control, so it must carry an accessible name.
  await expect(
    page.getByRole("button", { name: "Print report" }),
  ).toBeVisible();
});
