import { clerk, clerkSetup } from "@clerk/testing/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  FRIDGE_CHECK_NAME,
  SCRATCH_TICK_CHECK_NAME,
} from "../../support/checks.js";
import { clerkEmails, LOCALE_PREFIX } from "../../support/env.js";
import { recordsSearch } from "../../support/records.js";
import { ensurePending, openCheck } from "../../support/today.js";

const DASHBOARD = `${LOCALE_PREFIX}/dashboard`;

// Signing out ends the session, so these never touch the ones the other journeys share.
test.use({ storageState: { cookies: [], origins: [] } });
test.beforeAll(() => clerkSetup());

async function signIn(page: Page, role: "admin" | "employee") {
  // A page that loads Clerk without its own sign-in form, which would take over.
  await page.goto(`${LOCALE_PREFIX}/forbidden`);
  await clerk.signIn({ page, emailAddress: clerkEmails[role]() });
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: /@mailinator\.com/ }).click();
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
  await page.goto(DASHBOARD);
  const item = await ensurePending(page, FRIDGE_CHECK_NAME);
  const panel = await openCheck(page, item);
  await panel.getByRole("textbox").first().fill("-87.3");
  await page.getByRole("link", { name: "Records", exact: true }).click();
  await recordsSearch(page).fill("typed by the admin");
  expect(await wholePage(page)).toContain("-87.3");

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
  await page.goto(DASHBOARD);
  await expect(page.getByTestId("today-check-row").first()).toBeVisible();
  await isClean();
});

test("signing out in one tab clears the other", async ({ page, context }) => {
  await signIn(page, "admin");
  await page.goto(DASHBOARD);
  const other = await context.newPage();
  await other.goto(`${DASHBOARD}/records`);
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
  await page.goto(`${DASHBOARD}/checks`);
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
  await page.goto(`${DASHBOARD}/records`);
  await recordsSearch(page).fill("typed before it ran out");

  // While it starts, Clerk's script writes the session cookie again.
  await page.waitForFunction(() => window.Clerk?.loaded);
  await context.clearCookies();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await page.waitForURL(/\/sign-in/);

  // Retried: the page reloads itself, which can interrupt a look at it.
  await expect(async () => {
    expect(await wholePage(page)).not.toContain("typed before it ran out");
  }).toPass();
});
