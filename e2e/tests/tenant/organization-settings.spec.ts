import { expect, test } from "@playwright/test";
import { apiContext, json } from "../../support/api.js";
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

test("coming back keeps a typed name and shows a time zone changed meanwhile", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard/organization`);
  const api = await apiContext(page);
  const setTimeZone = (timezone: string) =>
    json(api, "patch", "/organizations/current", { timezone });
  const { organization } = await json<{ organization: { timezone: string } }>(
    api,
    "get",
    "/tenant/current",
  );
  const name = page.locator("#organization-name");
  await name.fill("E2E typed");

  try {
    await page.getByRole("link", { name: "Today", exact: true }).click();
    await page.waitForURL(`**${LOCALE_PREFIX}/dashboard`);
    await setTimeZone("Asia/Tokyo");
    await page.goBack();

    await expect(page.getByRole("combobox", { name: "Timezone" })).toHaveValue(
      /Tokyo/,
    );
    await expect(name).toHaveValue("E2E typed");
  } finally {
    await setTimeZone(organization.timezone);
    await api.dispose();
  }
});
