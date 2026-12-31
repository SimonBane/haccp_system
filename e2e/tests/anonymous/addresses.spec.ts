import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { tenantContextResponseSchema } from "@haccp/shared";
import en from "../../../apps/web/messages/en.json" with { type: "json" };
import { json, withApi } from "../../support/api.js";
import {
  DASHBOARD_PATH,
  LOCALE_PREFIX,
  storageStatePath,
} from "../../support/env.js";
import { RECORDS_PATH } from "../../support/records.js";

for (const path of ["/missing", "/missing/deeper"]) {
  test(`a wrong address shows the 404 page: ${path}`, async ({ page }) => {
    const response = await page.goto(`${LOCALE_PREFIX}${path}`);

    expect(response?.status()).toBe(404);
    await expect(page.getByText(en.NotFoundPage.description)).toBeVisible();
  });
}

test("a page says its language before any script runs", async ({ request }) => {
  const language = async (path: string, accepted: string) => {
    const html = await rawHtml(request, path, accepted);
    return /<html[^>]*\slang="([a-z]+)"/.exec(html)?.[1];
  };

  expect(await language("/", "bg")).toBe("bg");
  expect(await language("/en", "en")).toBe("en");
});

test.describe("staff", () => {
  test.use({ storageState: storageStatePath("employee") });

  test("are sent away from an admin screen before anything is shown", async ({
    page,
  }) => {
    await signedIn(page);

    const response = await page.request.get(RECORDS_PATH, {
      maxRedirects: 0,
    });

    expect(response.status()).toBe(307);
    expect(response.headers().location).toMatch(/\/en\/forbidden$/);
  });
});

test.describe("admin", () => {
  test.use({ storageState: storageStatePath("admin") });

  test("gets a frame first, and the company only after it", async ({
    page,
  }) => {
    await signedIn(page);
    const tenant = tenantContextResponseSchema.parse(
      await withApi(page, (api) => json(api, "get", "/tenant/current")),
    );

    const html = await rawHtml(page.request, DASHBOARD_PATH, "en");

    const frame = html.indexOf('data-testid="dashboard-frame"');
    expect(frame).toBeGreaterThan(-1);
    expect(html.indexOf(tenant.organization.name)).toBeGreaterThan(frame);
  });
});

/** A page visit renews Clerk's one-minute token, which a plain request can't. */
async function signedIn(page: Page) {
  await page.goto(DASHBOARD_PATH);
  await expect(page.getByRole("main")).toBeVisible();
}

async function rawHtml(
  request: APIRequestContext,
  path: string,
  accepted: string,
): Promise<string> {
  const response = await request.get(path, {
    headers: { "Accept-Language": accepted },
  });
  return response.text();
}
