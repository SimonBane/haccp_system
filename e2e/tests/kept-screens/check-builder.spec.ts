import type { CheckListResponse, TargetListResponse } from "@haccp/shared";
import { expect, test, type Page, type Response } from "@playwright/test";
import { json, withApi } from "../../support/api.js";
import {
  checksPath,
  defaultLocationId,
  saveCheck,
  SCRATCH_TICK_CHECK_NAME,
} from "../../support/checks.js";
import { DASHBOARD_PATH, E2E_PREFIX } from "../../support/env.js";
import { goTo, isLoadedAhead } from "../../support/menu.js";
import { EVERY_DAY } from "../../support/schedules.js";

const PREFIX = `${E2E_PREFIX} Kept`;
const CHECKS = `${DASHBOARD_PATH}/checks`;
const MAIN_CHECK = SCRATCH_TICK_CHECK_NAME;

async function removeOwn(page: Page) {
  await page.goto(CHECKS);
  await withApi(page, async (api) => {
    const locationId = await defaultLocationId(api);
    const checks = checksPath(locationId);
    const saved = await json<CheckListResponse>(api, "get", checks);
    for (const { check } of saved.items) {
      if (check.name.startsWith(PREFIX)) {
        await json(api, "delete", `${checks}/${check.id}`);
      }
    }
    const targets = `/locations/${locationId}/targets`;
    const { items } = await json<TargetListResponse>(api, "get", targets);
    for (const item of items) {
      if (item.name.startsWith(PREFIX)) {
        await json(api, "delete", `${targets}/${item.id}`);
      }
    }
  });
}

/** A check of the test's own, opened from the list. */
async function openOwnCheck(page: Page, name: string) {
  const checkId = await withApi(page, async (api) => {
    const { check } = await json<{ check: { id: string } }>(
      api,
      "post",
      checksPath(await defaultLocationId(api)),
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
  withApi(page, async (api) =>
    saveCheck(api, await defaultLocationId(api), checkId, () => ({ name })),
  );

const isCheckRead = (checkId: string) => (response: Response) =>
  response.request().method() === "GET" &&
  response.url().endsWith(`/checks/${checkId}`);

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

async function addAnItem(page: Page, name: string) {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Add item" });
  await form.getByRole("textbox", { name: "Name" }).fill(name);
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(form).toBeHidden();
}

const pressNewCheck = (page: Page) =>
  page.getByRole("button", { name: "New check" }).click();

test.beforeEach(({ page }) => removeOwn(page));
test.afterEach(({ page }) => removeOwn(page));

test.describe("a new check", () => {
  async function create(page: Page, name: string) {
    await pressNewCheck(page);
    await fillAndSave(page, name);
  }

  async function fillAndSave(
    page: Page,
    name: string,
    { checkRows = false } = {},
  ) {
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
    if (checkRows) {
      await expect(
        page.getByRole("heading", { name: "Checks", exact: true }),
      ).toBeVisible();
      await expect(page.getByText(MAIN_CHECK, { exact: true })).toBeHidden();
    }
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

  test("is in the list, though the list was loaded before it was saved", async ({
    page,
  }) => {
    const listLoaded = page.waitForResponse(isLoadedAhead("Checks"));
    await page.goto(`${CHECKS}/new`);
    await listLoaded;

    await fillAndSave(page, `${PREFIX} only`);
  });

  test("is in the list as soon as the list has rows", async ({ page }) => {
    await pressNewCheck(page);
    await page.route(/\/locations\/[^/]+\/checks$/, async (route) => {
      if (route.request().method() === "GET") {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      await route.continue();
    });
    await fillAndSave(page, `${PREFIX} new`, { checkRows: true });
  });

  test("is still there with Back, and empty from the button", async ({
    page,
  }) => {
    await pressNewCheck(page);
    await page.getByTestId("form-template").first().click();
    await typeName(page, `${PREFIX} half`);

    // A save on another screen must not lose it either.
    await goTo(page, "Equipment & areas");
    await addAnItem(page, `${PREFIX} item`);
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
    const read = page.waitForResponse(isCheckRead(checkId));
    await page.goBack();
    await read;

    await expect(title(page)).toHaveText(`${PREFIX} mine`);
    await submit(page).click();
    await expect(
      page.getByText("Someone else changed this check").first(),
    ).toBeVisible();
  });

  test("shows what someone else saved once its own edit is undone", async ({
    page,
  }) => {
    const checkId = await openOwnCheck(page, `${PREFIX} old`);
    await typeName(page, `${PREFIX} mine`);
    await goTo(page, "Today");
    await rename(page, checkId, `${PREFIX} theirs`);
    const read = page.waitForResponse(isCheckRead(checkId));
    await page.goBack();
    await read;
    await expect(title(page)).toHaveText(`${PREFIX} mine`);

    await page.getByRole("textbox", { name: "Name *" }).fill(`${PREFIX} old`);

    await expect(title(page)).toHaveText(`${PREFIX} theirs`);
    await expect(submit(page)).toBeDisabled();
  });

  test("stays as it was saved when an older answer comes late", async ({
    page,
  }) => {
    const checkId = await openOwnCheck(page, `${PREFIX} old`);
    await goTo(page, "Today");

    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    let answered = () => {};
    const isAnswered = new Promise<void>((resolve) => (answered = resolve));
    await page.route(`**/checks/${checkId}`, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch();
      await released;
      // The app may have given up on it.
      await route.fulfill({ response }).catch(() => undefined);
      answered();
    });
    const asked = page.waitForRequest(
      (request) =>
        request.method() === "GET" &&
        request.url().endsWith(`/checks/${checkId}`),
    );
    await page.goBack();
    await asked;
    await typeName(page, `${PREFIX} mine`);
    await submit(page).click();
    await expect(page.getByText("Check saved.")).toBeVisible();

    release();
    await isAnswered;
    // Long enough for the late answer to be drawn.
    await page.waitForTimeout(500);
    await expect(title(page)).toHaveText(`${PREFIX} mine`);
  });

  test("opens the card a link names, and keeps the edits", async ({ page }) => {
    const name = `${PREFIX} planned`;
    const checkId = await openOwnCheck(page, name);
    await withApi(page, async (api) =>
      saveCheck(api, await defaultLocationId(api), checkId, () => ({
        onDemand: false,
        schedules: [
          { weekdays: EVERY_DAY, scheduledTimes: ["12:00"], targets: [] },
        ],
      })),
    );
    await page.goto(CHECKS);
    await page.getByRole("table").getByText(name, { exact: true }).click();
    await typeName(page, `${PREFIX} typed`);
    await goTo(page, "Checks");
    await page.getByRole("tab", { name: "Day plan" }).click();
    await page.getByRole("button", { name }).first().click();
    await page.waitForURL(`**/checks/${checkId}?card=when`);

    await expect(
      page.getByRole("button", { name: "Edit when it's done" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(title(page)).toHaveText(`${PREFIX} typed`);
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
