import { expect, test } from "@playwright/test";
import { LOCALE_PREFIX } from "../../support/env.js";

test("editing the organization's name turns on Save and sends the new name", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard/organization`);
  // Never reaches the API: the other tests share this organization.
  await page.route(/\/organizations\/current/, (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.continue(),
  );
  const name = page.locator("#organization-name");
  const save = page.getByRole("button", { name: "Save", exact: true }).first();
  await expect(save).toBeDisabled();

  await name.fill("E2E renamed");
  await expect(save).toBeEnabled();

  const request = page.waitForRequest(
    (sent) =>
      sent.method() === "PATCH" &&
      sent.url().includes("/organizations/current"),
  );
  await save.click();
  expect((await request).postDataJSON()).toEqual({ name: "E2E renamed" });
});
