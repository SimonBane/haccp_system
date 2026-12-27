import {
  pickDefaultLocation,
  recordsListResponseSchema,
  tenantContextResponseSchema,
  zonedDateString,
  currentInstant,
} from "@haccp/shared";
import { expect, test } from "@playwright/test";
import { apiContext, json } from "../../support/api.js";
import { LOCALE_PREFIX } from "../../support/env.js";
import { ON_DEMAND_CHECK_NAME } from "../../support/checks.js";

test("logs an on-demand entry from Today and files it in Records", async ({
  page,
}) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);

  await page.getByTestId("log-entry").click();
  const panel = page.getByTestId("log-entry-panel");
  await panel
    .getByRole("button", { name: new RegExp(ON_DEMAND_CHECK_NAME) })
    .click();
  await panel.getByRole("checkbox", { name: "Cleaned" }).check();

  const created = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      /\/today\/checks\/[^/]+\/records$/.test(response.url()),
  );
  await panel.getByTestId("record-save").click();
  const response = await created;
  expect(response.status()).toBe(201);
  const { id: recordId } = (await response.json()) as { id: string };

  const api = await apiContext(page);
  const tenant = tenantContextResponseSchema.parse(
    await json(api, "get", "/tenant/current"),
  );
  const location = pickDefaultLocation(tenant.locations);
  try {
    await expect(
      page.locator(
        `[data-testid="today-check-row"][data-row-key="${recordId}"]`,
      ),
    ).toBeVisible();

    const today = zonedDateString(
      currentInstant(),
      tenant.organization.timezone,
    );
    const records = recordsListResponseSchema.parse(
      await json(
        api,
        "get",
        `/locations/${location.id}/records?dateFrom=${today}&dateTo=${today}&page=1&pageSize=100`,
      ),
    );
    expect(records.items.find((item) => item.id === recordId)).toMatchObject({
      kind: "on_demand",
      checkScheduleId: null,
    });
  } finally {
    // Leave the day as it was for journeys that count Today's rows, even after a failure.
    await json(
      api,
      "delete",
      `/locations/${location.id}/today/records/${recordId}`,
    );
    await api.dispose();
  }
});
