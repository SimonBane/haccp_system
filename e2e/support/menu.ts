import type { Page, Response } from "@playwright/test";
import { DASHBOARD_PATH } from "./env.js";

const SCREENS = {
  Today: DASHBOARD_PATH,
  Records: `${DASHBOARD_PATH}/records`,
  Checks: `${DASHBOARD_PATH}/checks`,
  "Equipment & areas": `${DASHBOARD_PATH}/targets`,
  Organization: `${DASHBOARD_PATH}/organization`,
} as const;

/** Through the menu, so the screen that is left stays alive behind the new one. */
export async function goTo(page: Page, name: keyof typeof SCREENS) {
  await page.getByRole("link", { name, exact: true }).click();
  await page.waitForURL(`**${SCREENS[name]}`);
}

export async function openUserMenu(page: Page) {
  await page
    .locator('[data-sidebar="footer"]')
    .getByRole("button", { name: /@/ })
    .click();
}

/** The menu's request for a whole screen, sent before anyone opens it. */
export const isLoadedAhead =
  (name: keyof typeof SCREENS) => (response: Response) =>
    new URL(response.url()).pathname === SCREENS[name] &&
    response.request().headers()["next-router-prefetch"] === "3";
