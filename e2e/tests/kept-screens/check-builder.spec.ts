import type { CheckListResponse } from "@haccp/shared";
import { expect, test, type Page } from "@playwright/test";
import { apiContext, json } from "../../support/api.js";
import { defaultLocationId, saveCheck } from "../../support/checks.js";
import { E2E_PREFIX, LOCALE_PREFIX } from "../../support/env.js";

const PREFIX = `${E2E_PREFIX} Kept`;
const CHECKS = `${LOCALE_PREFIX}/dashboard/checks`;

/** Runs against the API as the signed-in admin, at the default location. */
async function withApi<T>(
  page: Page,
  run: (
    api: Awaited<ReturnType<typeof apiContext>>,
    locationId: string,
  ) => Promise<T>,
): Promise<T> {
  const api = await apiContext(page);
  try {
    return await run(api, await defaultLocationId(api));
  } finally {
    await api.dispose();
  }
}

async function removeKeptChecks(page: Page) {
  await page.goto(CHECKS);
  await withApi(page, async (api, locationId) => {
    const path = `/locations/${locationId}/checks`;
    const { items } = await json<CheckListResponse>(api, "get", path);
    for (const { check } of items) {
      if (check.name.startsWith(PREFIX)) {
        await json(api, "delete", `${path}/${check.id}`);
      }
    }
  });
}

/** A check of the test's own, opened from the list. */
async function openOwnCheck(page: Page, name: string) {
  const checkId = await withApi(page, async (api, locationId) => {
    const { check } = await json<{ check: { id: string } }>(
      api,
      "post",
      `/locations/${locationId}/checks`,
      {
        name,
        category: "cleaning",
        appliesTo: "location",
        onDemand: true,
        definition: {
          correctiveAction: "off",
          fields: [
            { id: "done", type: "checkbox", label: "Done", required: true },
          ],
        },
        schedules: [],
      },
    );
    return check.id;
  });
  await page.goto(`${CHECKS}/${checkId}`);
  await expect(title(page)).toHaveText(name);
  return checkId;
}

const rename = (page: Page, checkId: string, name: string) =>
  withApi(page, (api, locationId) =>
    saveCheck(api, locationId, checkId, () => ({ name })),
  );

const title = (page: Page) =>
  page
    .getByTestId("check-builder-details-card")
    .getByRole("heading")
    .filter({ visible: true });

const submit = (page: Page) =>
  page.getByTestId("check-builder-submit").filter({ visible: true });

const startingPoints = (page: Page) =>
  page.getByRole("heading", { name: "How do you want to start?" });

async function typeName(page: Page, name: string) {
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByRole("textbox", { name: "Name *" }).fill(name);
  await expect(title(page)).toHaveText(name);
}

async function goTo(page: Page, name: "Today" | "Checks") {
  await page.getByRole("link", { name, exact: true }).click();
  await page.waitForURL(
    `**${name === "Today" ? `${LOCALE_PREFIX}/dashboard` : CHECKS}`,
  );
}

const pressNewCheck = (page: Page) =>
  page.getByRole("button", { name: "New check" }).click();

test.beforeEach(({ page }) => removeKeptChecks(page));
test.afterEach(({ page }) => removeKeptChecks(page));

test.describe("a new check", () => {
  async function create(page: Page, name: string) {
    await pressNewCheck(page);
    await expect(startingPoints(page)).toBeVisible();
    await page.getByTestId("form-template").first().click();
    await typeName(page, name);
    await page.getByRole("button", { name: "Edit what it checks" }).click();
    await page
      .getByRole("main")
      .getByRole("button", { name: "Location", exact: true })
      .click();
    await page.getByRole("button", { name: "Edit when it's done" }).click();
    await page.getByRole("button", { name: "Anytime", exact: true }).click();
    await submit(page).click();
    await page.waitForURL(`**${CHECKS}`);
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  }

  test("starts empty after another was saved", async ({ page }) => {
    await create(page, `${PREFIX} one`);
    await create(page, `${PREFIX} two`);

    await expect(
      page.getByText(`${PREFIX} one`, { exact: true }),
    ).toBeVisible();
    // The saved one can't come back either: saving it again would write over it.
    await page.goBack();
    await expect(startingPoints(page)).toBeVisible();
  });

  test("is still there with Back, and empty from the button", async ({
    page,
  }) => {
    await pressNewCheck(page);
    await page.getByTestId("form-template").first().click();
    await typeName(page, `${PREFIX} half`);

    await goTo(page, "Today");
    await page.goBack();
    await expect(title(page)).toHaveText(`${PREFIX} half`);

    await goTo(page, "Checks");
    await pressNewCheck(page);
    await expect(startingPoints(page)).toBeVisible();
  });
});

test.describe("an open check", () => {
  test("shows on return what someone else saved", async ({ page }) => {
    const checkId = await openOwnCheck(page, `${PREFIX} old`);
    await goTo(page, "Today");
    await rename(page, checkId, `${PREFIX} new`);
    await page.goBack();

    await expect(title(page)).toHaveText(`${PREFIX} new`);
    await expect(submit(page)).toBeDisabled();
  });

  test("keeps an unsaved edit, and never saves it over someone else's", async ({
    page,
  }) => {
    const checkId = await openOwnCheck(page, `${PREFIX} old`);
    await typeName(page, `${PREFIX} mine`);
    await goTo(page, "Today");
    await rename(page, checkId, `${PREFIX} theirs`);
    const read = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        response.url().endsWith(`/checks/${checkId}`),
    );
    await page.goBack();
    await read;

    await expect(title(page)).toHaveText(`${PREFIX} mine`);
    await submit(page).click();
    await expect(
      page.getByText("Someone else changed this check").first(),
    ).toBeVisible();
  });

  test("forgets discarded edits", async ({ page }) => {
    await openOwnCheck(page, `${PREFIX} saved`);
    await typeName(page, `${PREFIX} typed`);
    await page.getByRole("button", { name: "Checks", exact: true }).click();
    await page.getByRole("button", { name: "Discard", exact: true }).click();
    await page.waitForURL(`**${CHECKS}`);

    await page.goBack();
    await expect(title(page)).toHaveText(`${PREFIX} saved`);
  });

  test("leaves the chosen location alone when its question is left open", async ({
    page,
  }) => {
    await openOwnCheckFromList(page);
    await typeName(page, `${PREFIX} typed`);

    await page.getByRole("button", { name: "Location" }).click();
    await page
      .getByRole("menuitemradio", { name: `${E2E_PREFIX} Annex` })
      .click();
    const question = page.getByRole("alertdialog", {
      name: "Discard your changes?",
    });
    await expect(question).toBeVisible();

    await page.goBack();
    await expect(question).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Location" })).toContainText(
      `${E2E_PREFIX} Annex`,
    );

    // Coming back asks again, and keeping the edits goes back to the check's own location.
    await page.goForward();
    await question.getByRole("button", { name: "Keep editing" }).click();
    await expect(title(page)).toHaveText(`${PREFIX} typed`);
    await expect(
      page.getByRole("button", { name: "Location" }),
    ).not.toContainText(`${E2E_PREFIX} Annex`);
  });
});

/** From the list, so that Back stays inside the app. */
async function openOwnCheckFromList(page: Page) {
  await openOwnCheck(page, `${PREFIX} saved`);
  await goTo(page, "Checks");
  await page
    .getByRole("table")
    .getByText(`${PREFIX} saved`, { exact: true })
    .click();
  await expect(title(page)).toHaveText(`${PREFIX} saved`);
}
