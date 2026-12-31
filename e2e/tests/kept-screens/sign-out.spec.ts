import { clerkSetup } from "@clerk/testing/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "../../support/auth.js";
import {
  FRIDGE_CHECK_NAME,
  SCRATCH_TICK_CHECK_NAME,
} from "../../support/checks.js";
import { DASHBOARD_PATH } from "../../support/env.js";
import { goTo, openUserMenu } from "../../support/menu.js";
import { RECORDS_PATH, recordsSearch } from "../../support/records.js";
import { ensurePending, openCheck } from "../../support/today.js";

// Signing out ends the session, so these never touch the ones the other journeys share.
test.use({ storageState: { cookies: [], origins: [] } });
test.beforeAll(() => clerkSetup());

async function signOut(page: Page) {
  await openUserMenu(page);
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await page.waitForURL(/\/sign-in/);
}

/** Hidden screens and their fields included. */
const wholePage = (page: Page) =>
  page.evaluate(() =>
    [
      document.body.textContent,
      ...[...document.querySelectorAll("input, textarea")].map(
        (field) => (field as HTMLInputElement).value,
      ),
    ].join("\n"),
  );

test("nothing typed is left for the next person", async ({ page }) => {
  await signIn(page, "admin");
  await page.goto(DASHBOARD_PATH);
  const item = await ensurePending(page, FRIDGE_CHECK_NAME);
  const panel = await openCheck(page, item);
  await panel.getByRole("textbox").first().fill("-87.3");
  await goTo(page, "Records");
  await recordsSearch(page).fill("typed by the admin");
  expect(await wholePage(page)).toContain("typed by the admin");

  await signOut(page);
  const isClean = async () => {
    const text = await wholePage(page);
    expect(text).not.toContain("-87.3");
    expect(text).not.toContain("typed by the admin");
  };
  await isClean();
  await page.goBack();
  await page.waitForLoadState();
  await isClean();

  await signIn(page, "employee");
  await page.goto(DASHBOARD_PATH);
  await expect(page.getByTestId("today-check-row").first()).toBeVisible();
  await isClean();
});

test("signing out in one tab clears the other", async ({ page, context }) => {
  await signIn(page, "admin");
  await page.goto(DASHBOARD_PATH);
  const other = await context.newPage();
  await other.goto(RECORDS_PATH);
  await recordsSearch(other).fill("typed in the other tab");

  await signOut(page);

  await other.waitForURL(/\/sign-in/);
  expect(await wholePage(other)).not.toContain("typed in the other tab");
});

test("unsaved edits don't hold up signing out", async ({ page }) => {
  const warnings: string[] = [];
  page.on("dialog", (dialog) => {
    warnings.push(dialog.type());
    void dialog.accept();
  });
  await signIn(page, "admin");
  await page.goto(`${DASHBOARD_PATH}/checks`);
  await page
    .getByRole("table")
    .getByText(SCRATCH_TICK_CHECK_NAME, { exact: true })
    .click();
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByRole("textbox", { name: "Name *" }).fill("never saved");

  await signOut(page);

  expect(warnings).toEqual([]);
  expect(await wholePage(page)).not.toContain("never saved");
});

test("a session that ran out leaves nothing for the next person", async ({
  page,
  context,
}) => {
  await signIn(page, "admin");
  await page.goto(RECORDS_PATH);
  await recordsSearch(page).fill("typed before it ran out");

  // While it starts, Clerk's script writes the session cookie again.
  await page.waitForFunction(() => window.Clerk?.loaded);
  await context.clearCookies();
  // A screen that is never loaded ahead whole, so the server is asked who this is.
  await page.getByRole("link", { name: "Organization", exact: true }).click();
  await page.waitForURL(/\/sign-in/);

  // Retried: the page reloads itself, which can interrupt a look at it.
  await expect(async () => {
    expect(await wholePage(page)).not.toContain("typed before it ran out");
  }).toPass();
});
