import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { apiContext, json } from "../../support/api.js";
import { E2E_PREFIX, LOCALE_PREFIX } from "../../support/env.js";
import {
  SCRATCH_READING_CHECK_NAME,
  SCRATCH_TICK_CHECK_NAME,
  clearSchedules,
  ensureE2eChecks,
} from "../../support/checks.js";
import { createSchedule } from "../../support/schedules.js";
import { currentInstant } from "@haccp/shared";

type Tenant = { locations: { id: string; isDefault: boolean }[] };
type Named = { id: string; name?: string; checkName?: string; kind?: string };

const cardPath = (checkId: string, card: "what" | "when") =>
  `${LOCALE_PREFIX}/dashboard/checks/${checkId}?card=${card}`;
const isCheckSave =
  (checkId: string) => (request: { method(): string; url(): string }) =>
    request.method() === "PUT" && request.url().endsWith(`/checks/${checkId}`);

const INLINE_ITEM_PREFIX = `${E2E_PREFIX} Inline`;

async function defaultLocation(api: APIRequestContext) {
  const tenant = await json<Tenant>(api, "get", "/tenant/current");
  const location =
    tenant.locations.find((entry) => entry.isDefault) ?? tenant.locations[0];
  return { id: location.id, base: `/locations/${location.id}` };
}

/** The scratch checks keep schedules from earlier runs; saving over several asks to stop the others. */
async function clearScratchSchedules(api: APIRequestContext) {
  const { id } = await defaultLocation(api);
  await clearSchedules(
    api,
    id,
    new Set([SCRATCH_TICK_CHECK_NAME, SCRATCH_READING_CHECK_NAME]),
  );
}

test.beforeEach(async ({ page }) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  const api = await apiContext(page);
  try {
    await clearScratchSchedules(api);
  } finally {
    await api.dispose();
  }
});

/** The seed counts every E2E-prefixed item, so the items a journey makes must not pile up. */
test.afterEach(async ({ page }) => {
  await page.goto(`${LOCALE_PREFIX}/dashboard`);
  const api = await apiContext(page);
  try {
    await clearScratchSchedules(api);
    const { base } = await defaultLocation(api);
    const { items } = await json<{ items: Named[] }>(
      api,
      "get",
      `${base}/targets`,
    );
    const made = items.filter((row) =>
      (row.name ?? "").startsWith(INLINE_ITEM_PREFIX),
    );
    // The API refuses to delete a room that still holds anything.
    const roomsLast = [
      ...made.filter((row) => row.kind !== "area"),
      ...made.filter((row) => row.kind === "area"),
    ];
    for (const item of roomsLast) {
      await json(api, "delete", `${base}/targets/${item.id}`);
    }
  } finally {
    await api.dispose();
  }
});

async function scratchCheckIds(page: Page) {
  const api = await apiContext(page);
  try {
    const checks = await ensureE2eChecks(api);
    return { tick: checks.scratchTick, reading: checks.scratchReading };
  } finally {
    await api.dispose();
  }
}

/** Each time gets its own input: add one, then type into it. */
async function pickTimes(page: Page, times: string[]) {
  for (const time of times) {
    await page.getByRole("button", { name: "Add time" }).click();
    await page
      .getByRole("textbox", { name: /^Time \d+$/ })
      .last()
      .fill(time);
  }
}

/** The builder's What and When cards: one item list and one schedule per location. */
test.describe("Check builder where and when", () => {
  test("a schedule with no window is saved from the When card", async ({
    page,
  }) => {
    const { tick } = await scratchCheckIds(page);
    await page.goto(cardPath(tick, "when"));

    await page.getByRole("button", { name: "Scheduled", exact: true }).click();
    await pickTimes(page, ["08:00"]);
    await expect(
      page.getByRole("switch", { name: "Completion window" }),
    ).not.toBeChecked();

    const saved = page.waitForResponse((response) =>
      isCheckSave(tick)(response.request()),
    );
    await page.getByTestId("check-builder-submit").click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    const { schedules } = (await response.json()) as {
      schedules: { scheduledTimes: string[] }[];
    };

    expect(schedules).toHaveLength(1);
    expect(schedules[0].scheduledTimes).toEqual(["08:00"]);
    await expect(page.getByText("Check saved.")).toBeVisible();
  });

  test("reminders survive a second save and a reload", async ({ page }) => {
    const { tick } = await scratchCheckIds(page);
    await page.goto(cardPath(tick, "when"));
    const submit = page.getByTestId("check-builder-submit");
    const reminder = page.getByRole("button", { name: "Remove 10 min before" });
    const saveReminders = async () => {
      const saved = page.waitForResponse((response) =>
        isCheckSave(tick)(response.request()),
      );
      await submit.click();
      const response = await saved;
      expect(response.ok()).toBe(true);
      const body = (await response.json()) as { reminders: unknown[] };
      return body.reminders;
    };

    await page.getByRole("button", { name: "Scheduled", exact: true }).click();
    await pickTimes(page, ["08:00"]);
    await page.getByRole("button", { name: "Add reminder" }).click();
    await page.getByRole("menuitem", { name: "10 min before" }).click();
    expect(await saveReminders()).toEqual([{ offsetMinutes: -10 }]);
    await expect(submit).toBeDisabled();

    // No reload in between: the second save starts from what the first one returned.
    await pickTimes(page, ["12:00"]);
    expect(await saveReminders()).toEqual([{ offsetMinutes: -10 }]);
    await expect(submit).toBeDisabled();

    await page.reload();
    await expect(reminder).toBeVisible();
    await expect(submit).toBeDisabled();
  });

  test("an incomplete schedule points at the When card instead of saving", async ({
    page,
  }) => {
    const { tick } = await scratchCheckIds(page);
    const saves: string[] = [];
    page.on("request", (request) => {
      if (isCheckSave(tick)(request)) saves.push(request.url());
    });
    await page.goto(cardPath(tick, "when"));

    await page.getByRole("button", { name: "Scheduled", exact: true }).click();
    await page.getByTestId("check-builder-submit").click();

    await expect(page.getByText("Add at least one time.")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Edit when it's done" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(500);
    expect(saves).toEqual([]);
  });

  test("items, eight times and a window survive a reload", async ({ page }) => {
    const { reading } = await scratchCheckIds(page);
    const stamp = currentInstant().epochMilliseconds;
    const equipment = `${INLINE_ITEM_PREFIX} ${stamp}`;
    const room = `${INLINE_ITEM_PREFIX} Room ${stamp}`;
    const walls = `${INLINE_ITEM_PREFIX} Walls ${stamp}`;
    const api = await apiContext(page);
    try {
      const { base } = await defaultLocation(api);
      const made = await json<Named>(api, "post", `${base}/targets`, {
        name: room,
        kind: "area",
      });
      await json(api, "post", `${base}/targets`, {
        name: walls,
        kind: "component",
        parentId: made.id,
      });
      await json(api, "post", `${base}/targets`, {
        name: equipment,
        kind: "equipment",
      });
    } finally {
      await api.dispose();
    }
    await page.goto(cardPath(reading, "what"));

    // Rooms start folded; ticking one chooses the room alone, not what is in it.
    await expect(page.getByRole("checkbox", { name: walls })).toBeHidden();
    await page.getByRole("checkbox", { name: room }).click();
    await page.getByRole("button", { name: `Show what is in ${room}` }).click();
    await expect(page.getByRole("checkbox", { name: room })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: walls })).not.toBeChecked();
    await page.getByRole("checkbox", { name: equipment }).click();

    await page.getByRole("button", { name: "Edit when it's done" }).click();
    await page.getByRole("button", { name: "Scheduled", exact: true }).click();
    await pickTimes(page, [
      "08:00",
      "10:00",
      "12:00",
      "14:00",
      "16:00",
      "18:00",
      "20:00",
      "22:00",
    ]);
    await page.getByRole("switch", { name: "Completion window" }).click();
    // Turning the window on asks for both choices before it can save.
    await page.getByTestId("check-builder-submit").click();
    await expect(page.getByText("Choose when it opens.")).toBeVisible();
    await expect(page.getByText("Choose when it is overdue.")).toBeVisible();
    await page.getByRole("combobox", { name: "Opens" }).click();
    await page.getByRole("option", { name: "30 min before" }).click();
    await page.getByRole("combobox", { name: "Overdue" }).click();
    await page.getByRole("option", { name: "1 h after" }).click();

    const saved = page.waitForResponse((response) =>
      isCheckSave(reading)(response.request()),
    );
    await page.getByTestId("check-builder-submit").click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    const { schedules } = (await response.json()) as {
      schedules: {
        completionOpensBeforeMinutes: number;
        completionDueAfterMinutes: number | null;
        targets: { targetName: string }[];
      }[];
    };
    expect(schedules).toHaveLength(1);
    expect(schedules[0].targets.map((item) => item.targetName).sort()).toEqual(
      [equipment, room].sort(),
    );
    expect(schedules[0].completionOpensBeforeMinutes).toBe(30);
    expect(schedules[0].completionDueAfterMinutes).toBe(60);
    await expect(page.getByText("Check saved.")).toBeVisible();

    await page.reload();
    // What and when are rows of the check's own card, not cards of their own.
    const card = page.getByTestId("check-builder-details-card");
    await expect(card.getByTestId("check-builder-when-row")).toContainText(
      "8× · every 2 h, 08:00-22:00",
    );
    const what = card.getByTestId("check-builder-what-row");
    await expect(what).toContainText("2 items");
    await expect(what).not.toContainText(room);

    await page.getByRole("button", { name: "Edit when it's done" }).click();
    await expect(
      page.getByRole("switch", { name: "Completion window" }),
    ).toBeChecked();
    await expect(page.getByRole("combobox", { name: "Opens" })).toContainText(
      "30 min before",
    );
    await expect(page.getByRole("combobox", { name: "Overdue" })).toContainText(
      "1 h after",
    );
  });

  test("removing the schedule takes the check off this location", async ({
    page,
  }) => {
    const { tick } = await scratchCheckIds(page);
    const api = await apiContext(page);
    try {
      const location = await defaultLocation(api);
      await createSchedule(api, location.id, {
        checkId: tick,
        scheduledTimes: ["09:00"],
      });
    } finally {
      await api.dispose();
    }
    await page.goto(cardPath(tick, "when"));

    await page.getByRole("button", { name: "Remove schedule" }).click();
    await expect(page.getByTestId("check-builder-when-row")).toContainText(
      "Not scheduled",
    );

    const saved = page.waitForResponse((response) =>
      isCheckSave(tick)(response.request()),
    );
    await page.getByTestId("check-builder-submit").click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    const body = (await response.json()) as { schedules: unknown[] };

    expect(body.schedules).toEqual([]);
  });

  test("saving over other schedules asks first, and only a confirm stops them", async ({
    page,
  }) => {
    const { tick } = await scratchCheckIds(page);
    const api = await apiContext(page);
    try {
      const location = await defaultLocation(api);
      for (const time of ["09:00", "11:00"]) {
        await createSchedule(api, location.id, {
          checkId: tick,
          scheduledTimes: [time],
        });
      }
    } finally {
      await api.dispose();
    }
    const saves: string[] = [];
    page.on("request", (request) => {
      if (isCheckSave(tick)(request)) saves.push(request.url());
    });
    await page.goto(cardPath(tick, "when"));

    await pickTimes(page, ["10:00"]);
    await page.getByTestId("check-builder-submit").click();

    const dialog = page.getByRole("alertdialog", {
      name: "Stop the other schedules?",
    });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await page.waitForTimeout(500);
    expect(saves).toEqual([]);

    await page.getByTestId("check-builder-submit").click();
    const saved = page.waitForResponse((response) =>
      isCheckSave(tick)(response.request()),
    );
    await dialog.getByRole("button", { name: "Save" }).click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    const { schedules } = (await response.json()) as { schedules: unknown[] };

    expect(schedules).toHaveLength(1);
  });

  test("an old schedule link opens the builder on the When card", async ({
    page,
  }) => {
    const { tick } = await scratchCheckIds(page);
    const api = await apiContext(page);
    let scheduleId: string;
    try {
      const location = await defaultLocation(api);
      scheduleId = await createSchedule(api, location.id, {
        checkId: tick,
        scheduledTimes: ["09:00"],
      });
    } finally {
      await api.dispose();
    }
    await page.goto(
      `${LOCALE_PREFIX}/dashboard/checks/${tick}?tab=schedule&schedule=${scheduleId}`,
    );

    await expect(
      page.getByRole("button", { name: "Edit when it's done" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Build" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
