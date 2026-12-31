import {
  tenantContextResponseSchema,
  type TenantContextResponse,
} from "@haccp/shared";
import { expect, test } from "@playwright/test";
import { json, withApi } from "../../support/api.js";
import { DASHBOARD_PATH } from "../../support/env.js";
import { goTo } from "../../support/menu.js";

test("saved settings stay when an older answer comes late", async ({
  page,
}) => {
  await page.goto(`${DASHBOARD_PATH}/organization`);
  const name = page.getByRole("textbox", { name: "Name" });
  await expect(name).toBeVisible();
  const tenant = tenantContextResponseSchema.parse(
    await withApi(page, (api) => json(api, "get", "/tenant/current")),
  );
  const named = (value: string): TenantContextResponse => ({
    ...tenant,
    organization: { ...tenant.organization, name: value },
  });

  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let isFirst = true;
  // Answered here, so the shared organization keeps its name.
  await page.route("**/tenant/current", async (route) => {
    if (!isFirst) return route.fulfill({ json: named("New name") });
    isFirst = false;
    await released;
    await route.fulfill({ json: named(tenant.organization.name) });
  });
  await page.route("**/organizations/current/name", (route) =>
    route.fulfill({ json: named("New name").organization }),
  );

  await goTo(page, "Today");
  const asked = page.waitForRequest("**/tenant/current");
  await page.goBack();
  await asked;
  await name.fill("New name");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(
    page.getByText("Organization settings saved.").first(),
  ).toBeVisible();

  const late = page.waitForResponse("**/tenant/current");
  release();
  await late;
  // Long enough for the late answer to be drawn.
  await page.waitForTimeout(500);
  await expect(name).toHaveValue("New name");
});
