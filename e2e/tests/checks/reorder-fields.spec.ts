import type { CheckListResponse } from "@haccp/shared";
import { expect, test, type Page } from "@playwright/test";
import { json, withApi } from "../../support/api.js";
import { checksPath, defaultLocationId } from "../../support/checks.js";
import { DASHBOARD_PATH, E2E_PREFIX } from "../../support/env.js";

const NAME = `${E2E_PREFIX} Reorder`;
const CHECKS = `${DASHBOARD_PATH}/checks`;
const LABELS = ["First", "Second", "Third", "Fourth"];

async function removeOwn(page: Page) {
  await page.goto(CHECKS);
  await withApi(page, async (api) => {
    const checks = checksPath(await defaultLocationId(api));
    const saved = await json<CheckListResponse>(api, "get", checks);
    for (const { check } of saved.items) {
      if (check.name === NAME) {
        await json(api, "delete", `${checks}/${check.id}`);
      }
    }
  });
}

async function openOwnCheck(page: Page) {
  const checkId = await withApi(page, async (api) => {
    const { check } = await json<{ check: { id: string } }>(
      api,
      "post",
      checksPath(await defaultLocationId(api)),
      {
        name: NAME,
        category: "cleaning",
        appliesTo: "location",
        onDemand: true,
        definition: {
          correctiveAction: "off",
          fields: LABELS.map((label) => ({
            id: label.toLowerCase(),
            type: "checkbox",
            label,
            required: true,
          })),
        },
        schedules: [],
      },
    );
    return check.id;
  });
  await page.goto(`${CHECKS}/${checkId}`);
  await waitForGrips(page);
}

const grip = (page: Page, label: string) =>
  page.getByRole("button", { name: `Drag to reorder ${label}` });

/** The grips are drawn on the server and do nothing until dnd-kit describes them. */
const waitForGrips = (page: Page) =>
  expect(grip(page, "First")).toHaveAttribute("aria-describedby", /dnd-kit/);

/** The names carry each field's number, so this fails if only the DOM moved and the form did not. */
const expectOrder = (page: Page, labels: string[]) =>
  expect
    .poll(() =>
      page
        .getByRole("button", { name: /^Edit field \d/ })
        .evaluateAll((buttons) =>
          buttons.map((button) => button.getAttribute("aria-label")),
        ),
    )
    .toEqual(labels.map((label, index) => `Edit field ${index + 1}: ${label}`));

async function dragWithMouse(page: Page, label: string, onto: string) {
  const from = (await grip(page, label).boundingBox())!;
  const to = (await grip(page, onto).boundingBox())!;
  const x = from.x + from.width / 2;
  await page.mouse.move(x, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, to.y + to.height / 2, { steps: 20 });
  // The announcement is the only sign that the list has caught up with the pointer.
  await expect(
    page.getByText(`${label} moved to position ${LABELS.indexOf(onto) + 1}`),
  ).toBeAttached();
  await page.mouse.up();
}

/** One step at a time: a press made before the last move has settled is lost. */
async function pressAndAwait(
  page: Page,
  key: string,
  announcement: string | RegExp,
) {
  await page.keyboard.press(key);
  await expect(page.getByText(announcement)).toBeAttached();
  await page.waitForTimeout(300);
}

// Tall enough for every field: near an edge, a key press may scroll instead of moving.
test.use({ viewport: { width: 1280, height: 1100 } });

test.beforeEach(async ({ page }) => {
  await removeOwn(page);
  await openOwnCheck(page);
});
test.afterEach(({ page }) => removeOwn(page));

test.describe("reordering a check's fields", () => {
  test("the mouse moves a field down and up, and the order is saved", async ({
    page,
  }) => {
    await dragWithMouse(page, "First", "Third");
    await expectOrder(page, ["Second", "Third", "First", "Fourth"]);

    await page.reload();
    await waitForGrips(page);
    await expectOrder(page, LABELS);
    await dragWithMouse(page, "Fourth", "Second");
    await expectOrder(page, ["First", "Fourth", "Second", "Third"]);

    await page.getByTestId("check-builder-submit").click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Save" })
      .click();
    await expect(page.getByText("Check saved.")).toBeVisible();
    await page.reload();
    await expectOrder(page, ["First", "Fourth", "Second", "Third"]);
  });

  test("a field dropped below the list lands last", async ({ page }) => {
    const from = (await grip(page, "First").boundingBox())!;
    const last = (await grip(page, "Fourth").boundingBox())!;
    const x = from.x + from.width / 2;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, last.y + 180);
    await expect(
      page.getByText("First moved to position 4 of 4."),
    ).toBeAttached();
    await page.mouse.up();

    await expectOrder(page, ["Second", "Third", "Fourth", "First"]);
  });

  test("the keyboard moves only the field it picked up", async ({ page }) => {
    // Arrow keys also move the selected field, which must stay out of a drag.
    await page.getByRole("button", { name: "Edit field 4: Fourth" }).click();

    await grip(page, "First").focus();
    await pressAndAwait(page, "Space", /First.* position 1 of 4\./);
    await pressAndAwait(page, "ArrowDown", "First moved to position 2 of 4.");
    await pressAndAwait(page, "ArrowDown", "First moved to position 3 of 4.");
    await pressAndAwait(page, "ArrowUp", "First moved to position 2 of 4.");
    await pressAndAwait(page, "Space", "First dropped at position 2 of 4.");

    await expectOrder(page, ["Second", "First", "Third", "Fourth"]);
    await expect(grip(page, "First")).toBeFocused();
  });

  test("Escape puts the field back", async ({ page }) => {
    await grip(page, "Second").focus();
    await pressAndAwait(page, "Space", /Second.* position 2 of 4\./);
    await pressAndAwait(page, "ArrowDown", "Second moved to position 3 of 4.");
    await pressAndAwait(page, "Escape", "Moving Second cancelled.");

    await expectOrder(page, LABELS);
  });
});
