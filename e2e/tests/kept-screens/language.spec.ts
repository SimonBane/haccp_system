import { expect, test, type Page } from "@playwright/test";
import { E2E_PREFIX, LOCALE_PREFIX } from "../../support/env.js";

async function openUserMenu(page: Page, submenu: string) {
  // Choosing an option leaves its menu open.
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0, { timeout: 500 });
  }).toPass();
  await page.getByRole("button", { name: /@mailinator\.com/ }).click();
  await page.getByRole("menuitem", { name: submenu, exact: true }).click();
}

test("the location and theme chosen in one language hold in the other", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  await openUserMenu(page, "Language");
  await page.getByRole("menuitemradio", { name: "Български" }).click();

  const location = page.getByRole("button", { name: "Локация" });
  await location.click();
  await page
    .getByRole("menuitemradio", { name: `${E2E_PREFIX} Annex` })
    .click();
  await openUserMenu(page, "Тема");
  await page.getByRole("menuitemradio", { name: "Тъмна" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await openUserMenu(page, "Език");
  await page.getByRole("menuitemradio", { name: "English" }).click();

  await expect(page.getByRole("button", { name: "Location" })).toContainText(
    `${E2E_PREFIX} Annex`,
  );
  await expect(page.locator("html")).toHaveClass(/dark/);
});
