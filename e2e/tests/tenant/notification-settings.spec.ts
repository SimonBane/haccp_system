import type { NotificationSettings } from "@haccp/shared";
import {
  expect,
  test,
  type Locator,
  type Page,
  type Response,
} from "@playwright/test";
import { apiContext, json } from "../../support/api.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import { currentInstant } from "@haccp/shared";

const DASHBOARD = `${LOCALE_PREFIX}/dashboard`;
const SETTINGS_PATH = "/notification-settings";

const isCall = (response: Response, method: string, path = SETTINGS_PATH) =>
  response.request().method() === method && response.url().endsWith(path);

/** The defaults, which also end a pause. */
async function resetSettings(page: Page) {
  await page.goto(DASHBOARD);
  const api = await apiContext(page);
  try {
    await json(api, "patch", SETTINGS_PATH, {
      enabled: true,
      workingHours: null,
    });
  } finally {
    await api.dispose();
  }
}

async function openUserMenu(page: Page) {
  await page
    .locator('[data-sidebar="footer"]')
    .getByRole("button", { name: /@/ })
    .click();
}

async function openNotificationsMenu(page: Page) {
  await openUserMenu(page);
  await page
    .getByRole("menuitem", { name: /^Notifications\s*(On|Paused|Off)?$/ })
    .click();
}

async function choose(page: Page, picker: Locator, option: string) {
  await picker.click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

// The journeys change one person's settings.
test.describe.configure({ mode: "default" });

test.describe("Notification settings", () => {
  test.beforeEach(({ page }) => resetSettings(page));
  test.afterEach(({ page }) => resetSettings(page));

  test("working hours survive a reload", async ({ page }) => {
    const dialog = page.getByRole("dialog", { name: "Settings" });
    const mode = dialog.getByRole("combobox", { name: "Working hours" });
    const from = dialog.getByRole("combobox", { name: "From", exact: true });
    const to = dialog.getByRole("combobox", { name: "To", exact: true });
    await page.goto(DASHBOARD);

    await openUserMenu(page);
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await choose(page, mode, "Weekdays");
    const saved = page.waitForResponse(
      (response) =>
        isCall(response, "PATCH") &&
        Boolean(response.request().postData()?.includes('"09:00"')),
    );
    await choose(page, from, "9:00");
    expect((await saved).ok()).toBe(true);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();

    // Left first, so a late refresh after the save can't pass for the reload's read.
    await page.goto("about:blank");
    const loaded = page.waitForResponse((response) => isCall(response, "GET"));
    await page.goto(DASHBOARD);
    const { workingHours } = (await (
      await loaded
    ).json()) as NotificationSettings;
    expect(workingHours?.monday).toEqual({ from: "09:00", to: "18:00" });
    expect(workingHours?.saturday).toBeNull();

    await openNotificationsMenu(page);
    await page
      .getByRole("menuitem", { name: "Edit your working hours" })
      .click();
    // Anchored: the trigger also holds its arrow, and "19:00" contains "9:00".
    await expect(mode).toHaveText(/^Weekdays/);
    await expect(from).toHaveText(/^9:00/);
    await expect(to).toHaveText(/^18:00/);
  });

  test("a pause for an hour can be ended early", async ({ page }) => {
    const hour = page.getByRole("menuitem", { name: "For 1 hour" });
    const resume = page.getByRole("menuitem", {
      name: /^Resume notifications/,
    });
    const menus = page.getByRole("menu");
    // Within the hour before midnight the pause ends tomorrow.
    const pausedName = /Paused until (tomorrow at )?(1\d|2[0-3]|\d):[0-5]\d$/;
    await page.goto(DASHBOARD);
    await openNotificationsMenu(page);

    // Held back, so the menu can only be going by the click.
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(`**${SETTINGS_PATH}/pause`, async (route) => {
      await held;
      await route.continue();
    });
    const paused = page.waitForResponse((response) =>
      isCall(response, "POST", `${SETTINGS_PATH}/pause`),
    );
    const before = currentInstant().epochMilliseconds;
    await hour.click();
    await expect(menus).toHaveCount(0);
    await openNotificationsMenu(page);
    await expect(resume).toHaveAccessibleName(pausedName);
    await expect(hour).toBeHidden();

    answer();
    const { pausedUntil } = (await (
      await paused
    ).json()) as NotificationSettings;
    const minutes =
      (Temporal.Instant.from(pausedUntil!).epochMilliseconds - before) / 60_000;
    expect(minutes).toBeGreaterThan(59);
    expect(minutes).toBeLessThan(61);

    await page.reload();
    await openNotificationsMenu(page);
    await expect(resume).toHaveAccessibleName(pausedName);

    const resumed = page.waitForResponse((response) =>
      isCall(response, "DELETE", `${SETTINGS_PATH}/pause`),
    );
    await resume.click();
    await expect(menus).toHaveCount(0);
    await openNotificationsMenu(page);
    await expect(hour).toBeVisible();
    expect((await resumed).ok()).toBe(true);

    await page.reload();
    await openNotificationsMenu(page);
    await expect(hour).toBeVisible();
    await expect(resume).toBeHidden();
  });

  test("turned off in Settings, the menu says so and leads back", async ({
    page,
  }) => {
    const dialog = page.getByRole("dialog", { name: "Settings" });
    const enabled = dialog.getByRole("switch", {
      name: "Enable notifications",
    });
    await page.goto(DASHBOARD);

    await openUserMenu(page);
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await expect(enabled).toBeChecked();
    const saved = page.waitForResponse((response) => isCall(response, "PATCH"));
    await enabled.click();
    expect((await saved).ok()).toBe(true);
    await expect(enabled).not.toBeChecked();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();

    await page.reload();
    await openNotificationsMenu(page);
    await page
      .getByRole("menuitem", { name: /^Notifications are off/ })
      .click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(enabled).not.toBeChecked();
  });

  test("while off, the bell keeps its list and can turn them back on", async ({
    page,
  }) => {
    const api = await apiContext(page);
    try {
      await json(api, "patch", SETTINGS_PATH, { enabled: false });
    } finally {
      await api.dispose();
    }
    const bell = page.getByRole("dialog", { name: "Notifications" });
    const enable = bell.getByRole("switch", { name: "Enable notifications" });
    const list = bell
      .getByRole("listitem")
      .or(bell.getByText("No notifications yet"))
      .first();
    await page.goto(DASHBOARD);

    await page.getByRole("button", { name: /^Notifications.*, Off$/ }).click();
    await expect(list).toBeVisible();
    await expect(enable).not.toBeChecked();
    const saved = page.waitForResponse((response) => isCall(response, "PATCH"));
    await enable.click();
    const { enabled } = (await (await saved).json()) as NotificationSettings;
    expect(enabled).toBe(true);
    await expect(enable).toBeHidden();
    await expect(list).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(bell).toBeHidden();
  });
});
