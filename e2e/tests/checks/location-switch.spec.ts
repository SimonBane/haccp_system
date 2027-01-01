import { expect, test, type Page } from "@playwright/test";
import { apiContext, json } from "../../support/api.js";
import { ensureE2eChecks } from "../../support/checks.js";
import { E2E_PREFIX, LOCALE_PREFIX } from "../../support/env.js";

type Tenant = {
  locations: { id: string; name: string; isDefault: boolean }[];
};

const CHECKS_LIST = new RegExp(`${LOCALE_PREFIX}/dashboard/checks$`);
const checkPath = (checkId: string) =>
  `${LOCALE_PREFIX}/dashboard/checks/${checkId}`;

async function setup(page: Page) {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  const api = await apiContext(page);
  try {
    const checks = await ensureE2eChecks(api);
    const { locations } = await json<Tenant>(api, "get", "/tenant/current");
    const main = locations.find((entry) => entry.isDefault) ?? locations[0];
    const annex = locations.find(
      (entry) => entry.name === `${E2E_PREFIX} Annex`,
    );
    if (!annex) throw new Error("the seed made no Annex location");
    return { checkId: checks.scratchTick, main, annex };
  } finally {
    await api.dispose();
  }
}

async function locationCookie(page: Page) {
  const cookies = await page.context().cookies();
  return cookies.find((cookie) => cookie.name === "haccp_location_id")?.value;
}

async function switchTo(page: Page, name: string) {
  await page.getByRole("button", { name: "Location" }).click();
  await page.getByRole("menuitemradio", { name }).click();
  await expect(page.getByRole("menu", { name: "Location" })).toHaveCount(0);
}

/** A check belongs to one location, so the editor never shows it under another. */
test.describe("Check editor and the location switcher", () => {
  test("switching with nothing changed goes to the new location's checks", async ({
    page,
  }) => {
    const { checkId, main, annex } = await setup(page);
    await switchTo(page, main.name);
    await page.goto(checkPath(checkId));

    await switchTo(page, annex.name);

    await expect(page).toHaveURL(CHECKS_LIST);
    expect(await locationCookie(page)).toBe(annex.id);
  });

  test("unsaved changes ask first, and keeping them returns to the check's location", async ({
    page,
  }) => {
    const { checkId, main, annex } = await setup(page);
    await switchTo(page, main.name);
    await page.goto(checkPath(checkId));
    await page.getByRole("button", { name: "Edit details" }).click();
    await page.getByRole("textbox", { name: "Name *" }).fill("never saved");

    await switchTo(page, annex.name);
    const prompt = page.getByRole("alertdialog", {
      name: "Discard your changes?",
    });
    await expect(prompt).toBeVisible();
    await prompt.getByRole("button", { name: "Keep editing" }).click();

    await expect(page).toHaveURL(new RegExp(`/checks/${checkId}`));
    await expect.poll(() => locationCookie(page)).toBe(main.id);

    await switchTo(page, annex.name);
    await prompt.getByRole("button", { name: "Discard" }).click();

    await expect(page).toHaveURL(CHECKS_LIST);
    expect(await locationCookie(page)).toBe(annex.id);
  });

  test("another location's check is not found", async ({ page }) => {
    const { checkId, annex } = await setup(page);
    await switchTo(page, annex.name);
    await expect.poll(() => locationCookie(page)).toBe(annex.id);

    // The loading shell streams first, so the response is 200 and the 404 arrives in the page.
    await page.goto(checkPath(checkId));

    await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
    await expect(page.getByTestId("check-builder-submit")).toHaveCount(0);
  });
});
