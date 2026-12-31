import { addCalendarDays, calendarDay } from "@haccp/shared";
import { expect, test, type Page } from "@playwright/test";
import { CLEANING_CHECK_NAME } from "../../support/checks.js";
import { E2E_PREFIX, LOCALE_PREFIX } from "../../support/env.js";
import {
  dateRangeTrigger,
  ensureSubmittedRecord,
  isRecordsListRequest,
  nextRecordsQuery,
  openDateRange,
  printHref,
  recordRows,
  recordsSearch,
  RECORDS_PATH,
  recordsTable,
  toggleFilterOption,
} from "../../support/records.js";
import { rowByKey } from "../../support/schedules.js";
import { organizationToday } from "../../support/today.js";

const CLEANING_TASK = CLEANING_CHECK_NAME;

/**
 * The server render answers the default request and the list seeds it, so the first page
 * costs no client fetch. That makes the print link — built from the same local state —
 * the way to read the active range without forcing a request.
 */
async function activeRange(page: Page): Promise<{ from: string; to: string }> {
  const params = new URL(await printHref(page), "http://localhost")
    .searchParams;

  return { from: params.get("dateFrom")!, to: params.get("dateTo")! };
}

function spanInDays(range: { from: string; to: string }): number {
  return calendarDay(range.from).until(calendarDay(range.to)).days;
}

/** Finds the seeded check by search: its row's place in the list depends on what else the database holds. */
async function searchCleaningTask(page: Page): Promise<URLSearchParams> {
  const query = await nextRecordsQuery(page, () =>
    recordsSearch(page).fill(CLEANING_TASK),
  );
  await expect(page.getByText(CLEANING_TASK).first()).toBeVisible();
  return query;
}

let cleaningRecordId: string;

test.beforeEach(async ({ page }) => {
  // Once connected, the page reloads its rows, among the requests these tests wait for.
  await page.routeWebSocket(/\/realtime\//, () => {});
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  cleaningRecordId = await ensureSubmittedRecord(page, {
    title: CLEANING_TASK,
  });
});

test("an admin reaches Records from the sidebar and lands on the default range", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);

  await page.getByRole("link", { name: "Records" }).click();
  await expect(page).toHaveURL(new RegExp(`${RECORDS_PATH}$`));
  await expect(page.getByRole("heading", { name: "Records" })).toBeVisible();

  await expect(recordsTable(page)).toBeVisible();
  await expect(recordRows(page).first()).toBeVisible();
  await expect(dateRangeTrigger(page)).toBeVisible();

  // Seven inclusive organization-local dates.
  expect(spanInDays(await activeRange(page))).toBe(6);

  // Records offers search but no selection or column visibility.
  await expect(recordsSearch(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Columns" })).toHaveCount(0);

  // The default range holds the record made today.
  await searchCleaningTask(page);
  await expect(rowByKey(page, cleaningRecordId)).toBeVisible();
});

test("the Status filter sends canonical outcomes, newest first", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  const attention = await nextRecordsQuery(page, () =>
    toggleFilterOption(page, "Status", "Needs attention"),
  );
  expect(attention.get("outcome")).toBe("attention");
  expect(attention.get("sortBy")).toBe("entryAt");
  expect(attention.get("sortOrder")).toBe("desc");
  expect(attention.get("page")).toBe("1");

  const both = await nextRecordsQuery(page, () =>
    toggleFilterOption(page, "Status", "Missed"),
  );
  expect(both.get("outcome")).toBe("attention,missed");
});

test("a facet combines with the status and sends ids, never labels", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  await nextRecordsQuery(page, () =>
    toggleFilterOption(page, "Status", "Missed"),
  );
  const byCheck = await nextRecordsQuery(page, () =>
    toggleFilterOption(page, "Form", CLEANING_TASK),
  );

  expect(byCheck.get("check")).toMatch(/^[0-9a-f-]{36}$/);
  expect(byCheck.get("outcome")).toBe("missed");
});

test("only time sorts, and the day headings follow either order", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();
  await expect(
    page.locator('[data-slot="table-group-row"]').first(),
  ).toBeVisible();
  const sortButtons = page.getByRole("columnheader").getByRole("button");
  await expect(sortButtons).toHaveCount(1);

  // The header keeps its column's name and says how it sorts, for screen readers.
  const time = page.getByRole("columnheader", { name: "Time", exact: true });
  await expect(time).toHaveAttribute("aria-sort", "descending");

  // Newest first is the default, so the first click turns the order around.
  const byTime = await nextRecordsQuery(page, () => sortButtons.click());
  await expect(time).toHaveAttribute("aria-sort", "ascending");
  expect(byTime.get("sortBy")).toBe("entryAt");
  expect(byTime.get("sortOrder")).toBe("asc");
  await expect(
    page.locator('[data-slot="table-group-row"]').first(),
  ).toBeVisible();
});

test("search asks the server once typing settles", async ({ page }) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  const searched = await searchCleaningTask(page);
  expect(searched.get("search")).toBe(CLEANING_TASK);
  expect(searched.get("page")).toBe("1");
});

test("the date range blocks the future and applies a preset only on Apply", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  await openDateRange(page);
  const openDay = (day: string) =>
    page.locator(`td[data-day="${day}"]:not([data-disabled])`);
  await expect(openDay(organizationToday())).toBeVisible();
  // On a month's last day tomorrow is on the next page, which has to be out of reach too.
  await expect(openDay(addCalendarDays(organizationToday(), 1))).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Go to the Next Month" }),
  ).toBeDisabled();

  let requested = false;
  const listen = (request: Parameters<typeof isRecordsListRequest>[0]) => {
    if (isRecordsListRequest(request)) requested = true;
  };
  page.on("request", listen);
  // Exact: the calendar's own arrow is named "Go to the Previous Month".
  await page
    .getByRole("button", { name: "Previous month", exact: true })
    .click();
  await page.waitForTimeout(300);
  page.off("request", listen);
  expect(requested).toBe(false);

  const previousMonth = await nextRecordsQuery(page, () =>
    page.getByRole("button", { name: "Apply" }).click(),
  );
  expect(previousMonth.get("dateFrom")).toMatch(/^\d{4}-\d{2}-01$/);
  // Read off the trigger: a month with no records has no print link to read it from.
  for (const key of ["dateFrom", "dateTo"]) {
    const [year, month, day] = previousMonth.get(key)!.split("-");
    await expect(dateRangeTrigger(page)).toContainText(
      `${day}.${month}.${year}`,
    );
  }
});

test("an empty filter says why and clears back to every check", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  const firstKey = (await recordRows(page)
    .first()
    .getAttribute("data-row-key"))!;

  // Nobody records a missed check, so rows exist in range but none can match both.
  await nextRecordsQuery(page, () =>
    toggleFilterOption(page, "Status", "Missed"),
  );
  await nextRecordsQuery(page, () => toggleFilterOption(page, "Recorded by"));

  await expect(
    page.getByText("No records match the selected filters"),
  ).toBeVisible();
  await expect(recordRows(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).click();

  await expect(rowByKey(page, firstKey)).toBeVisible();
});

test("a failed load offers a retry that recovers", async ({ page }) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  await page.route("**/locations/*/records?*", (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: "INTERNAL_SERVER_ERROR", message: "boom" }),
    }),
  );

  await nextRecordsQuery(page, () =>
    toggleFilterOption(page, "Status", "Missed"),
  );

  const error = page.getByTestId("data-table-error");
  await expect(error).toBeVisible();

  await page.unroute("**/locations/*/records?*");
  await page.getByTestId("data-table-retry").click();

  await expect(error).toBeHidden();
});

test("a record opens from the keyboard in a side sheet and steps to the next", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  // Scoped to a known row: what else is scheduled today varies between runs.
  await searchCleaningTask(page);
  const open = page
    .locator("tr", { hasText: CLEANING_TASK })
    .first()
    .getByRole("button", { name: /^View record:/ });
  await open.focus();
  await page.keyboard.press("Enter");

  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(CLEANING_TASK).first()).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "History" })).toBeVisible();
  await expect(sheet.getByText(/^\d+ of \d+$/)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

test("the print link carries the facets but no status, paging or sort", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  await nextRecordsQuery(page, () =>
    toggleFilterOption(page, "Form", CLEANING_TASK),
  );
  await nextRecordsQuery(page, () =>
    toggleFilterOption(page, "Status", "Needs attention"),
  );

  const href = await printHref(page);

  expect(href).toContain("/records/print?");
  expect(href).toMatch(/check=[0-9a-f-]{36}/);
  expect(href).not.toContain("outcome=");
  expect(href).not.toContain("page=");
  expect(href).not.toContain("sortBy=");
});

test("switching location never shows the previous location's rows", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();
  await expect(recordRows(page).first()).toBeVisible();

  const annexRequest = page.waitForRequest(isRecordsListRequest);

  await page.getByRole("button", { name: "Location" }).click();
  await page
    .getByRole("menuitemradio", { name: `${E2E_PREFIX} Annex` })
    .click();
  await annexRequest;

  // The annex has no seeded work, so the main site's rows must be gone.
  await expect(recordRows(page)).toHaveCount(0);
  await expect(page.getByText("Nothing recorded in this period")).toBeVisible();
});
