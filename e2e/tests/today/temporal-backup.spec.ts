import { expect, test } from "@playwright/test";
import { LOCALE_PREFIX } from "../../support/env.js";

test("Today works in a browser without Temporal", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.addInitScript(() => {
    Reflect.deleteProperty(globalThis, "Temporal");
  });
  const row = page
    .getByTestId("today-check-row")
    .and(page.locator(":enabled"))
    .last();

  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  await row.click();

  await expect(row).toHaveAttribute("aria-current", "true");
  expect(problems).toEqual([]);
});
