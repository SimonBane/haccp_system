import { expect, test } from "@playwright/test";
import { DASHBOARD_PATH } from "../../support/env.js";
import { RECORDS_PATH } from "../../support/records.js";

test("turning a phone keeps a half-filled form", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${DASHBOARD_PATH}/organization/employees`);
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
  await page.goto(DASHBOARD_PATH);
  await expect(page.locator("[id^='S:']")).toHaveCount(0);
  // Not the first: beside the list, that one opens on its own.
  const row = page.getByTestId("today-check-row").last();
  const key = await row.getAttribute("data-row-key");
  await row.click();
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.setViewportSize({ width: 1366, height: 1024 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.locator('[data-testid="today-check-row"][aria-current="true"]'),
  ).toHaveAttribute("data-row-key", key!);

  await page.setViewportSize({ width: 1024, height: 1366 });
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("turning a tablet keeps the print dialog and its choices", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.goto(RECORDS_PATH);
  await page.getByRole("button", { name: "Print report" }).first().click();
  const dialog = page.getByRole("dialog", {
    name: /^Print (report|journals)$/,
  });
  await dialog.getByRole("button", { name: "Select all" }).click();
  const print = dialog.getByRole("button", { name: "Print", exact: true });
  const href = await print.getAttribute("href");
  expect(href).toBeTruthy();

  await page.setViewportSize({ width: 700, height: 1024 });
  await expect(print).toHaveAttribute("href", href!);
  await page.setViewportSize({ width: 1024, height: 700 });
  await expect(print).toHaveAttribute("href", href!);
});

test("turning a tablet keeps the open notifications", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.goto(DASHBOARD_PATH);
  await page.getByRole("button", { name: /^Notifications/ }).click();
  const list = page.getByRole("dialog", { name: "Notifications" });
  await expect(list).toBeVisible();

  await page.setViewportSize({ width: 700, height: 1024 });
  await expect(list).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 700 });
  await expect(list).toBeVisible();
});
