import {
  addCalendarDays,
  CHECK_SCHEDULE_ALL_WEEKDAYS,
  DEFAULT_NOTIFICATION_SETTINGS,
  getWeekdayFromDate,
  LIVE_EVENT,
  liveTopic,
  notificationSettingsResponseSchema,
  pauseEnd,
  wallClockToInstant,
  zonedDateString,
  type NotificationSettings,
  type WorkingHours,
  currentInstant,
  instantToIso,
} from "@haccp/shared";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { settleBackground } from "../../src/core/background.js";
import { db } from "../../src/core/db/client.js";
import {
  notificationSettings,
  notificationWorkingHours,
  users,
} from "../../src/core/db/schema/index.js";
import {
  settingsColumns,
  toNotificationSettings,
} from "../../src/modules/notification-settings/notification-settings.repository.js";
import { someoneWaitsForALock } from "./harness/db.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";
import {
  apiRequest,
  asAdmin,
  asEmployee,
  type Actor,
} from "./harness/request.js";
import { supabaseFake } from "./harness/supabase-fake.js";

// Not the default zone, and no whole-hour offset, so a wrong zone shows.
const TIME_ZONE = "Asia/Kathmandu";

const DAYS_OFF: WorkingHours = {
  monday: null,
  tuesday: null,
  wednesday: null,
  thursday: null,
  friday: null,
  saturday: null,
  sunday: null,
};

const SOME_DAYS: WorkingHours = {
  ...DAYS_OFF,
  friday: { from: "12:00", to: "22:00" },
  sunday: { from: "08:00", to: "00:00" },
};

/** Every day starts at its own time, so the wrong day shows. */
const EVERY_DAY: WorkingHours = {
  monday: { from: "07:00", to: "18:00" },
  tuesday: { from: "07:30", to: "18:00" },
  wednesday: { from: "08:00", to: "18:00" },
  thursday: { from: "08:30", to: "18:00" },
  friday: { from: "09:00", to: "18:00" },
  saturday: { from: "09:30", to: "18:00" },
  sunday: { from: "10:00", to: "18:00" },
};

const read = (actor: Actor) => apiRequest("/notification-settings", { actor });

const update = (actor: Actor, input: unknown) =>
  apiRequest("/notification-settings", {
    method: "PATCH",
    actor,
    body: JSON.stringify(input),
  });

const pause = (actor: Actor, input: unknown) =>
  apiRequest("/notification-settings/pause", {
    method: "POST",
    actor,
    body: JSON.stringify(input),
  });

const resume = (actor: Actor) =>
  apiRequest("/notification-settings/pause", { method: "DELETE", actor });

async function answerOf(
  request: Promise<Response>,
): Promise<NotificationSettings> {
  const response = await request;
  expect(response.status).toBe(200);
  return notificationSettingsResponseSchema.parse(await response.json());
}

const settingsRows = () => db.select().from(notificationSettings);
const hourRows = () => db.select().from(notificationWorkingHours);

/** Both sides of the request, in case it ran across the organization's midnight. */
async function pauseUntilTomorrow(actor: Actor, workingHours: WorkingHours) {
  const endAt = (now: Temporal.Instant) =>
    instantToIso(
      pauseEnd(
        { until: "tomorrow" },
        { workingHours, now, timeZone: TIME_ZONE },
      )!,
    );

  const before = currentInstant();
  const { pausedUntil } = await answerOf(pause(actor, { until: "tomorrow" }));
  expect([endAt(before), endAt(currentInstant())]).toContain(pausedUntil);
  return pausedUntil;
}

const daysFromToday = (days: number) =>
  addCalendarDays(zonedDateString(currentInstant(), TIME_ZONE), days);

describe("notification settings API", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "quiet", timeZone: TIME_ZONE });
  });

  it("answers the defaults without saving anything", async () => {
    expect(await answerOf(read(asEmployee(org)))).toEqual(
      DEFAULT_NOTIFICATION_SETTINGS,
    );

    expect(await settingsRows()).toEqual([]);
    expect(await hourRows()).toEqual([]);
  });

  it("saves working hours and reads them back", async () => {
    const saved = {
      ...DEFAULT_NOTIFICATION_SETTINGS,
      workingHours: SOME_DAYS,
    };

    expect(
      await answerOf(update(asEmployee(org), { workingHours: SOME_DAYS })),
    ).toEqual(saved);
    expect(await answerOf(read(asEmployee(org)))).toEqual(saved);
    expect(await hourRows()).toHaveLength(2);
  });

  it("replaces the hours, and removes them for any time", async () => {
    await answerOf(update(asEmployee(org), { workingHours: SOME_DAYS }));
    const later: WorkingHours = {
      ...DAYS_OFF,
      monday: { from: "06:30", to: "14:00" },
    };

    const replaced = await answerOf(
      update(asEmployee(org), { workingHours: later }),
    );

    expect(replaced.workingHours).toEqual(later);
    expect(await hourRows()).toEqual([
      {
        userId: org.employee.userId,
        weekday: "monday",
        startsAt: "06:30",
        endsAt: "14:00",
      },
    ]);

    const anyTime = await answerOf(
      update(asEmployee(org), { workingHours: null }),
    );

    expect(anyTime.workingHours).toBeNull();
    expect(await hourRows()).toEqual([]);
  });

  it("changes only what was sent", async () => {
    await answerOf(update(asEmployee(org), { workingHours: SOME_DAYS }));

    expect(await answerOf(update(asEmployee(org), { enabled: false }))).toEqual(
      {
        enabled: false,
        workingHours: SOME_DAYS,
        pausedUntil: null,
      },
    );

    const hoursOnly = await answerOf(
      update(asEmployee(org), { workingHours: EVERY_DAY }),
    );
    expect(hoursOnly).toMatchObject({
      enabled: false,
      workingHours: EVERY_DAY,
    });
  });

  it("ends a pause when notifications are turned off", async () => {
    await answerOf(pause(asEmployee(org), { until: "hour" }));

    const off = await answerOf(
      update(asEmployee(org), { enabled: false, workingHours: SOME_DAYS }),
    );

    expect(off).toEqual({
      enabled: false,
      workingHours: SOME_DAYS,
      pausedUntil: null,
    });
    const on = await answerOf(update(asEmployee(org), { enabled: true }));
    expect(on.pausedUntil).toBeNull();
  });

  it("turns on without the pause made while off", async () => {
    await answerOf(update(asEmployee(org), { enabled: false }));
    await answerOf(pause(asEmployee(org), { until: "tomorrow" }));

    const on = await answerOf(update(asEmployee(org), { enabled: true }));

    expect(on).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
  });

  it("stores a pause while notifications are off", async () => {
    await answerOf(update(asEmployee(org), { enabled: false }));

    const paused = await answerOf(pause(asEmployee(org), { until: "hour" }));

    expect(paused.enabled).toBe(false);
    expect(paused.pausedUntil).not.toBeNull();
  });

  it("pauses for an hour", async () => {
    const before = currentInstant().epochMilliseconds;

    const { pausedUntil } = await answerOf(
      pause(asEmployee(org), { until: "hour" }),
    );

    const end = Temporal.Instant.from(pausedUntil!).epochMilliseconds;
    expect(end).toBeGreaterThanOrEqual(before + 60 * 60_000);
    expect(end).toBeLessThanOrEqual(
      currentInstant().epochMilliseconds + 60 * 60_000,
    );
  });

  it("pauses until tomorrow's first working minute in the organization's zone", async () => {
    await answerOf(update(asEmployee(org), { workingHours: EVERY_DAY }));

    const pausedUntil = await pauseUntilTomorrow(asEmployee(org), EVERY_DAY);

    expect((await answerOf(read(asEmployee(org)))).pausedUntil).toBe(
      pausedUntil,
    );
  });

  it("pauses until a chosen moment in the organization's zone", async () => {
    const date = daysFromToday(3);

    const { pausedUntil } = await answerOf(
      pause(asEmployee(org), { until: "moment", date, time: "14:30" }),
    );

    expect(pausedUntil).toBe(
      instantToIso(wallClockToInstant(date, "14:30", TIME_ZONE)),
    );
  });

  it("refuses a moment that has passed", async () => {
    const response = await pause(asEmployee(org), {
      until: "moment",
      date: daysFromToday(-1),
      time: "09:00",
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      message: "The pause must end in the future, within a year",
    });
    expect(await settingsRows()).toEqual([]);
    expect(await hourRows()).toEqual([]);
  });

  it("works out the pause from the hours as they are after a change in progress", async () => {
    await answerOf(update(asEmployee(org), { workingHours: EVERY_DAY }));
    const tomorrow = daysFromToday(1);
    const weekday = getWeekdayFromDate(tomorrow);
    let changed!: () => void;
    let commit!: () => void;
    const isChanged = new Promise<void>((resolve) => (changed = resolve));
    const mayCommit = new Promise<void>((resolve) => (commit = resolve));
    const change = db.transaction(async (tx) => {
      await tx
        .update(notificationSettings)
        .set({ enabled: true })
        .where(eq(notificationSettings.userId, org.employee.userId));
      await tx.update(notificationWorkingHours).set({ startsAt: "11:30" });
      changed();
      await mayCommit;
    });
    await isChanged;

    const paused = pause(asEmployee(org), { until: "tomorrow" });
    try {
      await vi.waitFor(async () =>
        expect(await someoneWaitsForALock(db)).toBe(true),
      );
    } finally {
      commit();
      await change;
    }

    const { pausedUntil, workingHours } = await answerOf(paused);
    expect(workingHours?.[weekday]?.from).toBe("11:30");
    // Unless midnight passed since `tomorrow` was read.
    if (daysFromToday(1) === tomorrow) {
      expect(pausedUntil).toBe(
        instantToIso(wallClockToInstant(tomorrow, "11:30", TIME_ZONE)),
      );
    }
  });

  it("doesn't move a pause when the hours change", async () => {
    await answerOf(update(asEmployee(org), { workingHours: EVERY_DAY }));
    const pausedUntil = await pauseUntilTomorrow(asEmployee(org), EVERY_DAY);

    const after = await answerOf(
      update(asEmployee(org), { workingHours: SOME_DAYS }),
    );

    expect(after.pausedUntil).toBe(pausedUntil);
  });

  it("resumes", async () => {
    await answerOf(update(asEmployee(org), { workingHours: SOME_DAYS }));
    await answerOf(pause(asEmployee(org), { until: "hour" }));

    const resumed = await answerOf(resume(asEmployee(org)));

    expect(resumed).toEqual({
      enabled: true,
      workingHours: SOME_DAYS,
      pausedUntil: null,
    });
    expect(await answerOf(read(asEmployee(org)))).toEqual(resumed);
  });

  it("keeps people apart", async () => {
    await answerOf(
      update(asEmployee(org), { enabled: false, workingHours: SOME_DAYS }),
    );

    expect(await answerOf(read(asAdmin(org)))).toEqual(
      DEFAULT_NOTIFICATION_SETTINGS,
    );

    const { pausedUntil } = await answerOf(
      pause(asEmployee(org), { until: "hour" }),
    );
    await answerOf(update(asAdmin(org), { workingHours: EVERY_DAY }));
    await answerOf(pause(asAdmin(org), { until: "hour" }));
    await answerOf(update(asAdmin(org), { workingHours: SOME_DAYS }));
    await answerOf(pause(asAdmin(org), { until: "tomorrow" }));
    await answerOf(resume(asAdmin(org)));

    expect(await answerOf(read(asEmployee(org)))).toEqual({
      enabled: false,
      workingHours: SOME_DAYS,
      pausedUntil,
    });

    // And the other way round.
    const admins = await answerOf(pause(asAdmin(org), { until: "hour" }));
    await answerOf(update(asEmployee(org), { workingHours: EVERY_DAY }));
    await answerOf(pause(asEmployee(org), { until: "tomorrow" }));
    await answerOf(resume(asEmployee(org)));

    expect(await answerOf(read(asAdmin(org)))).toEqual(admins);
  });

  it("reads several people's settings in one query", async () => {
    await answerOf(update(asEmployee(org), { workingHours: SOME_DAYS }));

    const rows = await db
      .select({ userId: users.id, ...settingsColumns(db, users.id) })
      .from(users)
      .leftJoin(
        notificationSettings,
        eq(notificationSettings.userId, users.id),
      );

    expect(
      Object.fromEntries(
        rows.map((row) => [row.userId, toNotificationSettings(row)]),
      ),
    ).toEqual({
      [org.employee.userId]: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        workingHours: SOME_DAYS,
      },
      [org.admin.userId]: DEFAULT_NOTIFICATION_SETTINGS,
    });
  });

  it.each([
    ["a change", (actor: Actor) => update(actor, { enabled: false })],
    ["a pause", (actor: Actor) => pause(actor, { until: "hour" })],
    ["a resume", (actor: Actor) => resume(actor)],
  ])("tells only that person's devices about %s", async (_name, send) => {
    await answerOf(send(asEmployee(org)));
    await settleBackground();

    expect(supabaseFake.requests).toEqual([
      [
        {
          topic: liveTopic(org.employee.clerkUserId),
          event: LIVE_EVENT.NOTIFICATION_SETTINGS,
          payload: {},
          private: true,
        },
      ],
    ]);
  });

  it("keeps one whole set when two changes run at once", async () => {
    // Rows to replace, so two unguarded changes would collide on them.
    await answerOf(update(asEmployee(org), { workingHours: EVERY_DAY }));
    const first: WorkingHours = {
      ...DAYS_OFF,
      monday: { from: "06:00", to: "14:00" },
      tuesday: { from: "06:00", to: "14:00" },
    };
    const second: WorkingHours = {
      ...DAYS_OFF,
      monday: { from: "14:00", to: "22:00" },
      friday: { from: "14:00", to: "22:00" },
    };

    await Promise.all(
      [first, second].map((workingHours) =>
        answerOf(update(asEmployee(org), { workingHours })),
      ),
    );

    const { workingHours } = await answerOf(read(asEmployee(org)));
    expect([first, second]).toContainEqual(workingHours);
    expect(Object.keys(workingHours!).sort()).toEqual(
      [...CHECK_SCHEDULE_ALL_WEEKDAYS].sort(),
    );
  });

  it.each([
    ["GET", "/notification-settings"],
    ["PATCH", "/notification-settings"],
    ["POST", "/notification-settings/pause"],
    ["DELETE", "/notification-settings/pause"],
  ])("needs a member for %s %s", async (method, path) => {
    const response = await apiRequest(path, { method });

    expect(response.status).toBe(401);
  });
});
