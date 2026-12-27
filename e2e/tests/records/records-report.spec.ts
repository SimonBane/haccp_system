import { expect, test, type Page } from "@playwright/test";
import { apiContext, json } from "../../support/api.js";
import {
  createSchedule,
  todayItemForSchedule,
} from "../../support/schedules.js";
import { CLEANING_CHECK_NAME, ensureE2eChecks } from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import {
  ensureSubmittedRecord,
  hasHorizontalOverflow,
  printHref,
  printLink,
  RECORDS_PATH,
  recordsTable,
} from "../../support/records.js";
import { currentInstant, instantToIso } from "@haccp/shared";

const CLEANING_TASK = CLEANING_CHECK_NAME;
const REPORT_PATH = `${LOCALE_PREFIX}/records/print`;

const GRID_PAGE_SIZE = 100;

type Tenant = { locations: { id: string; isDefault: boolean }[] };

async function defaultLocationId(page: Page): Promise<string> {
  const api = await apiContext(page);
  try {
    const tenant = await json<Tenant>(api, "get", "/tenant/current");
    return (
      tenant.locations.find((entry) => entry.isDefault) ?? tenant.locations[0]
    ).id;
  } finally {
    await api.dispose();
  }
}

/** The link the print dialog builds is the only supported entry point, so read the range from it. */
function reportHref(page: Page): Promise<string> {
  return printHref(page);
}

function reportTable(page: Page) {
  return page.getByRole("table");
}

function recordRows(page: Page) {
  return page.locator("tbody[data-report-record]");
}

function reportRow(page: Page, id: string) {
  return page.locator(`tbody[data-report-record][data-row-id="${id}"]`);
}

async function openReportFromRecords(page: Page): Promise<void> {
  await page.goto(await reportHref(page));
  await expect(
    page.getByRole("heading", { name: "Records report" }),
  ).toBeVisible();
}

let cleaningRecordId: string;

test.beforeEach(async ({ page }) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  cleaningRecordId = await ensureSubmittedRecord(page, {
    title: CLEANING_TASK,
  });
});

test("the print action opens the report for the grid's current selection", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  const params = new URL(await reportHref(page), "http://localhost")
    .searchParams;

  expect(params.get("locationId")).toBeTruthy();
  expect(params.get("dateFrom")).toBeTruthy();
  expect(params.get("dateTo")).toBeTruthy();
  expect(params.has("page")).toBe(false);
  expect(params.has("pageSize")).toBe(false);
  expect(params.has("sortBy")).toBe(false);
  expect(params.has("sortOrder")).toBe(false);

  const print = await printLink(page);
  const [report] = await Promise.all([
    page.waitForEvent("popup"),
    print.click(),
  ]);

  await expect(
    report.getByRole("heading", { name: "Inspection journals" }),
  ).toBeVisible();
  await expect(report.getByText(CLEANING_TASK).first()).toBeVisible();
});

test("the journals print gives each check its own journal", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  const href = await printHref(page, "journals");
  expect(new URL(href, "http://localhost").searchParams.get("layout")).toBe(
    "journals",
  );

  await page.goto(href);
  await expect(
    page.getByRole("heading", { name: "Inspection journals" }),
  ).toBeVisible();
  await expect(
    page.locator("section[data-report-journal]").filter({
      has: page.getByRole("heading", { name: CLEANING_TASK }),
    }),
  ).toHaveCount(1);
});

test("the deviations print lists only failed checks", async ({ page }) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  await page.goto(await printHref(page, "deviations"));

  await expect(
    page.getByRole("heading", { name: "Deviations report" }),
  ).toBeVisible();
  const entries = page.locator("tr[data-report-entry]");
  await expect(entries.filter({ hasText: "Missed" })).toHaveCount(0);
  await expect(
    page.locator(`tr[data-report-entry][data-row-id="${cleaningRecordId}"]`),
  ).toHaveCount(0);
});

test("the report carries a status filter chosen on Records", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  const href = await reportHref(page);
  const locationId = new URL(href, "http://localhost").searchParams.get(
    "locationId",
  )!;
  const params = new URL(href, "http://localhost").searchParams;

  await page.goto(
    `${REPORT_PATH}?locationId=${locationId}&dateFrom=${params.get("dateFrom")}&dateTo=${params.get("dateTo")}&state=missed`,
  );

  await expect(
    page.getByRole("heading", { name: "Records report" }),
  ).toBeVisible();
  const states = await recordRows(page).evaluateAll((nodes) =>
    nodes.map((node) => node.textContent?.includes("Missed") ?? false),
  );
  expect(states.every(Boolean)).toBe(true);
});

test("the report shows no application chrome and no navigation", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await openReportFromRecords(page);

  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Records" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Print report" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Print / Save as PDF" }),
  ).toBeVisible();
});

test("the report lists as many records as Records does for the same filters", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await expect(recordsTable(page)).toBeVisible();

  const href = await reportHref(page);
  const params = new URL(href, "http://localhost").searchParams;
  const locationId = params.get("locationId")!;

  const api = await apiContext(page);
  // Records pages and totals a room as one row, so count the records inside every page.
  let recordCount = 0;
  let pageCount = 1;
  for (let number = 1; number <= pageCount; number += 1) {
    const grid = await json<{ total: number; items: unknown[] }>(
      api,
      "get",
      `/locations/${locationId}/records?dateFrom=${params.get("dateFrom")}&dateTo=${params.get("dateTo")}&page=${number}&pageSize=${GRID_PAGE_SIZE}`,
    );
    recordCount += grid.items.length;
    pageCount = Math.ceil(grid.total / GRID_PAGE_SIZE);
  }
  await api.dispose();

  await page.goto(href);
  await expect(reportTable(page)).toBeVisible();
  await expect(recordRows(page)).toHaveCount(recordCount);
});

test("every reported row appears exactly once, in a stable order", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  const href = await reportHref(page);

  const read = async () => {
    await page.goto(href);
    await expect(reportTable(page)).toBeVisible();
    return recordRows(page).evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-row-id")),
    );
  };

  const first = await read();
  const second = await read();

  expect(first).toEqual(second);
  expect(new Set(first).size).toBe(first.length);
});

test("an opened no-deadline occurrence prints as Open with no deadline content", async ({
  page,
}) => {
  const locationId = await defaultLocationId(page);
  const api = await apiContext(page);
  const checks = await ensureE2eChecks(api);
  const scheduleId = await createSchedule(api, locationId, {
    checkId: checks.scratchTick,
    scheduledTimes: ["23:59"],
    completionOpensBeforeMinutes: 1440,
    completionDueAfterMinutes: null,
  });
  const { occurrenceId } = await todayItemForSchedule(api, scheduleId);
  await api.dispose();

  await page.goto(RECORDS_PATH);
  await openReportFromRecords(page);

  const row = reportRow(page, occurrenceId);
  await expect(row).toHaveCount(1);

  // "Open" only: no timing suffix, and no deadline or scheduling-window content.
  await expect(row).toContainText("Open");
  await expect(row).not.toContainText("late");
  await expect(row).not.toContainText("Deadline");
  await expect(row).not.toContainText("Available from");
});

test("a submitted record with no deadline prints as Done, never late", async ({
  page,
}) => {
  const locationId = await defaultLocationId(page);
  const api = await apiContext(page);
  const checks = await ensureE2eChecks(api);
  const scheduleId = await createSchedule(api, locationId, {
    checkId: checks.scratchTick,
    scheduledTimes: ["23:59"],
    completionOpensBeforeMinutes: 1440,
    completionDueAfterMinutes: null,
  });
  await api.dispose();

  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  const recordId = await ensureSubmittedRecord(page, { scheduleId });

  await page.goto(RECORDS_PATH);
  await openReportFromRecords(page);

  const row = reportRow(page, recordId);
  await expect(row).toContainText("Done");
  await expect(row).not.toContainText("late");
});

test("a submitted row names its recorder on a single line", async ({
  page,
}) => {
  await page.goto(RECORDS_PATH);
  await openReportFromRecords(page);

  const row = recordRows(page).filter({ hasText: CLEANING_TASK }).first();

  await expect(row.getByRole("row")).toHaveCount(1);
  await expect(row.getByRole("cell").last()).not.toBeEmpty();
});

test("a future date in a crafted URL is refused without a table", async ({
  page,
}) => {
  const locationId = await defaultLocationId(page);
  const tomorrow = instantToIso(currentInstant().add({ hours: 24 })).slice(
    0,
    10,
  );

  await page.goto(
    `${REPORT_PATH}?locationId=${locationId}&dateFrom=${tomorrow}&dateTo=${tomorrow}`,
  );

  await expect(
    page.getByRole("heading", { name: "Invalid report request" }),
  ).toBeVisible();
  await expect(reportTable(page)).toHaveCount(0);
});

test("paging and sorting are refused in a crafted URL", async ({ page }) => {
  await page.goto(RECORDS_PATH);
  const href = await reportHref(page);

  await page.goto(`${href}&page=1&pageSize=25&sortBy=title`);

  await expect(
    page.getByRole("heading", { name: "Invalid report request" }),
  ).toBeVisible();
  await expect(reportTable(page)).toHaveCount(0);
});

test("a valid range with nothing eligible renders a complete zero-record report", async ({
  page,
}) => {
  const locationId = await defaultLocationId(page);

  await page.goto(
    `${REPORT_PATH}?locationId=${locationId}&dateFrom=2019-01-01&dateTo=2019-01-31`,
  );

  await expect(
    page.getByRole("heading", { name: "Records report" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "No records in this period" }),
  ).toBeVisible();
  await expect(reportTable(page)).toHaveCount(0);
  await expect(page.getByText("Generated by SafeCheck")).toBeVisible();
});

test("a multi-month range is accepted", async ({ page }) => {
  const locationId = await defaultLocationId(page);
  const today = currentInstant();
  const dateTo = instantToIso(today).slice(0, 10);
  const dateFrom = instantToIso(today.subtract({ hours: 89 * 24 })).slice(
    0,
    10,
  );

  await page.goto(
    `${REPORT_PATH}?locationId=${locationId}&dateFrom=${dateFrom}&dateTo=${dateTo}`,
  );

  await expect(
    page.getByRole("heading", { name: "Records report" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Report too large" }),
  ).toHaveCount(0);
});

test("the report stays navigable on a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(RECORDS_PATH);
  await openReportFromRecords(page);

  await expect(
    page.getByRole("button", { name: "Print / Save as PDF" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Back to Records" }),
  ).toBeVisible();
  expect(await hasHorizontalOverflow(page)).toBe(false);
});

/** Print emulation at an A4-width viewport: the phone viewport is not a print surface. */
test("print media hides the screen controls and does not overflow the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.goto(RECORDS_PATH);
  await openReportFromRecords(page);

  await page.emulateMedia({ media: "print" });

  await expect(
    page.getByRole("button", { name: "Print / Save as PDF" }),
  ).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Back to Records" }),
  ).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Records report" }),
  ).toBeVisible();
  await expect(reportTable(page)).toBeVisible();
  expect(await hasHorizontalOverflow(page)).toBe(false);
});
