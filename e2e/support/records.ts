import type { Page, Request } from "@playwright/test";
import { expect } from "@playwright/test";
import { apiContext, json } from "./api.js";
import { CLEANING_ANSWERS } from "./checks.js";
import { DASHBOARD_PATH } from "./env.js";
import { todayItemForSchedule } from "./schedules.js";
import { fetchTodayItems } from "./today.js";

export const RECORDS_PATH = `${DASHBOARD_PATH}/records`;

/**
 * A submitted record is Records-eligible immediately, even before its due time, so
 * one API write gives the grid a deterministic row without waiting for a due slot.
 */
/** Only for schedules of a tick check: the record is a single required tick. Returns the record id. */
export async function ensureSubmittedRecord(
  page: Page,
  which: { title: string } | { scheduleId: string },
): Promise<string> {
  const api = await apiContext(page);

  try {
    const item =
      "scheduleId" in which
        ? await todayItemForSchedule(api, which.scheduleId)
        : (await fetchTodayItems(api)).find(
            (entry) => entry.title === which.title,
          );
    expect(
      item,
      `Today has no check for ${JSON.stringify(which)}`,
    ).toBeDefined();

    if (item!.recordState === "active" && item!.recordId) {
      return item!.recordId;
    }

    const tenant = await json<{
      locations: { id: string; isDefault: boolean }[];
    }>(api, "get", "/tenant/current");
    const location =
      tenant.locations.find((entry) => entry.isDefault) ?? tenant.locations[0];

    // An earlier journey may have voided this occurrence's record; PUT reactivates it by id.
    const saved = await json<{ id: string }>(
      api,
      item!.recordId ? "put" : "post",
      item!.recordId
        ? `/locations/${location.id}/today/records/${item!.recordId}`
        : `/locations/${location.id}/today/occurrences/${item!.occurrenceId}/record`,
      { values: CLEANING_ANSWERS },
    );
    return saved.id;
  } finally {
    await api.dispose();
  }
}

export function isRecordsListRequest(request: Request): boolean {
  return (
    request.method() === "GET" &&
    /\/locations\/[^/]+\/records\?/.test(request.url())
  );
}

/** Query parameters of the next Records list request the page issues. */
export async function nextRecordsQuery(
  page: Page,
  action: () => Promise<void>,
): Promise<URLSearchParams> {
  const [request] = await Promise.all([
    page.waitForRequest(isRecordsListRequest),
    action(),
  ]);

  return new URL(request.url()).searchParams;
}

export function recordRows(page: Page) {
  return page.locator("tr[data-row-key]");
}

export function recordsTable(page: Page) {
  return page.getByRole("table");
}

export function dateRangeTrigger(page: Page) {
  return page.getByRole("button", { name: "Date range" });
}

export async function openDateRange(page: Page): Promise<void> {
  await dateRangeTrigger(page).click();
  await expect(page.getByRole("dialog").first()).toBeVisible();
}

/** The shared Filters menu: each filter is a submenu of checkable options. */
export function filtersMenu(page: Page) {
  // Exact, or it also matches the Clear filters button an active filter adds.
  return page.getByRole("button", { name: "Filter", exact: true });
}

/** Opens the Filters menu, toggles one option of one filter (its first, unless named), and closes it. */
export async function toggleFilterOption(
  page: Page,
  filter: string,
  option?: string,
): Promise<void> {
  await filtersMenu(page).click();
  await page.getByRole("menuitem", { name: filter }).hover();
  const options = page.getByRole("menuitemcheckbox");
  await (
    option === undefined
      ? options.first()
      : page.getByRole("menuitemcheckbox", { name: option })
  ).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  // A closing menu is still clickable, so reopening it at once would hit the old options.
  await expect(page.getByRole("menu")).toHaveCount(0);
}

export function recordsSearch(page: Page) {
  return page.getByPlaceholder("Search", { exact: true });
}

export type PrintLayout = "journals" | "list" | "deviations";

/** The print action opens a dialog with nothing ticked; selecting all gives Print the journal pack link. */
export async function printLink(page: Page) {
  await page.getByRole("button", { name: "Print report" }).first().click();
  // A phone titles the same dialog "Print journals".
  const dialog = page.getByRole("dialog", {
    name: /^Print (report|journals)$/,
  });
  // Print stays disabled, with no link, until the journal list has loaded.
  await expect(dialog.getByRole("checkbox").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Select all" }).click();
  // Base UI renders the action as an anchor with role="button", not a link.
  return dialog.getByRole("button", { name: "Print", exact: true });
}

/** Reads the link and closes the dialog; the dialog offers only journals, so other layouts are set on the URL. */
export async function printHref(
  page: Page,
  layout: PrintLayout = "list",
): Promise<string> {
  const href = (await (await printLink(page)).getAttribute("href"))!;
  await page.keyboard.press("Escape");
  const url = new URL(href, "http://localhost");
  if (layout === "list") url.searchParams.delete("layout");
  else url.searchParams.set("layout", layout);
  return `${url.pathname}?${url.searchParams.toString()}`;
}

type DocumentGlobal = {
  document: { documentElement: { scrollWidth: number; clientWidth: number } };
};

/** The e2e tsconfig has no DOM lib, so the page globals are narrowed by hand. */
export async function hasHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const { document } = globalThis as unknown as DocumentGlobal;
    return (
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth + 1
    );
  });
}
