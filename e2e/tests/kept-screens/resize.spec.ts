import { expect, test } from "@playwright/test";
import { FRIDGE_CHECK_NAME } from "../../support/checks.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import { ensurePending, todayRow } from "../../support/today.js";

const DASHBOARD = `${LOCALE_PREFIX}/dashboard`;

test("turning a phone keeps a half-filled form", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${DASHBOARD}/organization/employees`);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const name = page.getByRole("dialog").getByRole("textbox").first();
  await name.fill("Half typed");

  for (const size of [
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await expect(name).toHaveValue("Half typed");
  }
});

test("turning a tablet keeps the open check", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 1366 });
  await page.goto(DASHBOARD);
  const item = await ensurePending(page, FRIDGE_CHECK_NAME);
  await todayRow(page, item).click();
  await page
    .getByRole("dialog", { name: item.title })
    .getByRole("textbox")
    .first()
    .fill("4.2");

  await page.setViewportSize({ width: 1366, height: 1024 });
  await expect(
    page
      .getByRole("complementary", { name: item.title })
      .getByRole("textbox")
      .first(),
  ).toHaveValue("4.2");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.setViewportSize({ width: 1024, height: 1366 });
  await expect(
    page.getByRole("dialog", { name: item.title }).getByRole("textbox").first(),
  ).toHaveValue("4.2");
});
