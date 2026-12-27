import { expect, test } from "@playwright/test";
import { clerkFrontendApiHost, LOCALE_PREFIX } from "../../support/env.js";
import { currentInstant } from "@haccp/shared";

const DASHBOARD = `${LOCALE_PREFIX}/dashboard`;

test.describe("Today's first load", () => {
  test("the checks can be read before Clerk's script has loaded", async ({
    page,
  }) => {
    await page.route(`https://${clerkFrontendApiHost()}/npm/**`, (route) =>
      route.abort(),
    );

    await page.goto(DASHBOARD);

    await expect(page.getByTestId("today-check-row").first()).toBeVisible();
  });

  test("nothing can be pressed until the page is listening", async ({
    page,
  }) => {
    await page.route(/\/_next\/static\/.*\.js/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    // The last one: the first is open from the start, and one not open yet takes no press.
    const row = page
      .getByTestId("today-check-row")
      .and(page.locator(":enabled"))
      .last();

    await page.goto(DASHBOARD, { waitUntil: "commit" });
    await expect(row).toBeVisible();
    // Waits until the row takes presses; one that landed earlier would be lost.
    await row.click();

    await expect(row).toHaveAttribute("aria-current", "true");
  });

  test("a device clock that is off does not make the page render twice", async ({
    page,
  }) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    await page.clock.install({
      time: currentInstant().add({ minutes: 3 }).epochMilliseconds,
    });

    await page.goto(DASHBOARD);
    await expect(page.getByTestId("today-check-row").first()).toBeVisible();
    await expect(page.locator("main")).toContainText(/\d+ of \d+ done/);
    await page.waitForLoadState("networkidle");

    // React reports a server and browser mismatch as error 418.
    expect(problems.filter((text) => /418|hydrat/i.test(text))).toEqual([]);
  });
});
