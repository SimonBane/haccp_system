import {
  addCalendarDays,
  ORG_ROLE,
  wallClockToInstant,
  zonedDateString,
  zonedTimeString,
  type PushPayload,
  currentInstant,
} from "@haccp/shared";
import { asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleBackground } from "../../src/core/background.js";
import { db } from "../../src/core/db/client.js";
import {
  checkOccurrences,
  checkRecords,
  checks,
  checkSchedules,
  notificationDeliveries,
  notifications,
  organizationMemberLocations,
  organizationMemberships,
  organizations,
  pushSubscriptions,
  reminders,
  targets,
  users,
} from "../../src/core/db/schema/index.js";
import { MEMBERSHIP_STATUS } from "../../src/core/db/schema/organization-memberships.js";
import { notificationService } from "../../src/modules/notifications/notification.service.js";
import { dueReminderRepository } from "../../src/modules/reminders/due-reminder.repository.js";
import { dueReminderService } from "../../src/modules/reminders/due-reminder.service.js";
import {
  recordContextFor,
  seedOccurrence,
  seedOrganization,
  type SeededOrg,
} from "./harness/fixtures.js";
import { apiRequest } from "./harness/request.js";

const sendNotification = vi.hoisted(() => vi.fn());

vi.mock("web-push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("web-push")>()),
  sendNotification,
}));

const sentry = vi.hoisted(() => ({
  captureException: vi.fn(),
  flush: vi.fn<(timeout?: number) => Promise<boolean>>(),
}));

vi.mock("../../src/lib/sentry.js", () => ({ isSentryEnabled: () => true }));
vi.mock("@sentry/hono/node", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sentry/hono/node")>()),
  ...sentry,
}));

const CRON_SECRET = process.env.CRON_SECRET ?? "test-cron-secret-integration";
const TZ = "Europe/Sofia";
/** A Thursday. */
const DAY = "2026-01-15";
const LONG_AGO = Temporal.Instant.from("2020-01-01T00:00:00Z");

const at = (time: string, date = DAY) => wallClockToInstant(date, time, TZ);
const later = (instant: Temporal.Instant, seconds: number) =>
  instant.add({ milliseconds: seconds * 1000 });

describe("due reminders", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    sendNotification.mockReset().mockResolvedValue({ statusCode: 201 });
    sentry.captureException.mockReset();
    sentry.flush.mockReset().mockResolvedValue(true);
    org = await seedOrganization(db, { slug: "due" });
    // Both of main's checks at 09:00.
    await db
      .update(checkSchedules)
      .set({ scheduledTimes: ["09:00"] })
      .where(eq(checkSchedules.id, org.schedules.temperature.id));
  });

  afterEach(async () => {
    await settleBackground();
    vi.restoreAllMocks();
  });

  async function remind(
    checkId: string,
    offsetMinutes: number,
    {
      of = org,
      locationId = of.locations.main.id,
      createdAt = LONG_AGO,
    }: {
      of?: SeededOrg;
      locationId?: string;
      createdAt?: Temporal.Instant;
    } = {},
  ): Promise<void> {
    await db.insert(reminders).values({
      organizationId: of.organizationId,
      locationId,
      checkId,
      offsetMinutes,
      createdAt,
    });
  }

  type OccurrenceOptions = Partial<Parameters<typeof seedOccurrence>[2]>;

  const cleaningAt = (time: string, options: OccurrenceOptions = {}) =>
    seedOccurrence(db, org, {
      type: "cleaning",
      occurrenceDate: DAY,
      scheduledTime: time,
      ...options,
    });
  const fridgeAt = (time: string, options: OccurrenceOptions = {}) =>
    seedOccurrence(db, org, {
      type: "temperature",
      occurrenceDate: DAY,
      scheduledTime: time,
      ...options,
    });

  /** The same check and time, for one more fridge. */
  async function secondFridge(occurrenceId: string): Promise<string> {
    const [target] = await db
      .insert(targets)
      .values({
        locationId: org.locations.main.id,
        kind: "equipment",
        name: "Fridge 2",
      })
      .returning();
    const [first] = await db
      .select()
      .from(checkOccurrences)
      .where(eq(checkOccurrences.id, occurrenceId));
    const [row] = await db
      .insert(checkOccurrences)
      .values({
        ...first,
        id: randomUUID(),
        targetId: target.id,
        targetName: target.name,
      })
      .returning();
    return row.id;
  }

  async function record(occurrenceId: string): Promise<void> {
    await db.insert(checkRecords).values({
      ...(await recordContextFor(db, occurrenceId)),
      values: {},
      result: "not_evaluated",
      createdByUserId: org.employee.userId,
      recordedAt: currentInstant(),
      recordedByUserId: org.employee.userId,
    });
  }

  const undo = (occurrenceId: string) =>
    db
      .update(checkRecords)
      .set({ voidedAt: currentInstant(), voidedByUserId: org.employee.userId })
      .where(eq(checkRecords.occurrenceId, occurrenceId));

  async function run(now: Temporal.Instant): Promise<void> {
    await dueReminderService.notifyDue(db, now);
    await settleBackground();
  }

  const saved = (membershipId = org.employee.membershipId) =>
    db
      .select()
      .from(notifications)
      .where(eq(notifications.membershipId, membershipId))
      .orderBy(asc(notifications.createdAt), asc(notifications.dedupeKey));

  async function namesSent(membershipId?: string): Promise<string[][]> {
    const rows = await saved(membershipId);
    return rows.map(
      ({ data }) => (data as { checkNames: string[] }).checkNames,
    );
  }

  it("reaches the location's admins and the employees assigned to it", async () => {
    const [user] = await db
      .insert(users)
      .values({
        firstName: "Mira",
        lastName: "Annex",
        email: `annex-${randomUUID()}@due.test`,
      })
      .returning();
    const [elsewhere] = await db
      .insert(organizationMemberships)
      .values({
        organizationId: org.organizationId,
        userId: user.id,
        role: ORG_ROLE.EMPLOYEE,
        status: MEMBERSHIP_STATUS.ACTIVE,
      })
      .returning();
    await db.insert(organizationMemberLocations).values({
      membershipId: elsewhere.id,
      locationId: org.locations.annex.id,
      organizationId: org.organizationId,
    });
    await remind(org.checks.cleaning.id, -10);
    await cleaningAt("09:00");

    await run(at("08:50"));

    const expected = {
      organizationId: org.organizationId,
      locationId: org.locations.main.id,
      kind: "check_reminder",
      data: { scheduledTime: "09:00", checkNames: ["Cleaning"] },
      readAt: null,
    };
    expect(await saved(org.employee.membershipId)).toMatchObject([expected]);
    expect(await saved(org.admin.membershipId)).toMatchObject([expected]);
    expect(await saved(elsewhere.id)).toEqual([]);
  });

  it("counts a check's items once", async () => {
    await remind(org.checks.fridgeCheck.id, -10);
    await secondFridge(await fridgeAt("09:00"));

    await run(at("08:50"));

    expect(await namesSent()).toEqual([["Fridge check"]]);
  });

  it("combines checks with the same time and offset, sorted by name", async () => {
    await remind(org.checks.fridgeCheck.id, -10);
    await remind(org.checks.cleaning.id, -10);
    await fridgeAt("09:00");
    await cleaningAt("09:00");

    await run(at("08:50"));

    expect(await namesSent()).toEqual([["Cleaning", "Fridge check"]]);
    expect(await namesSent(org.admin.membershipId)).toEqual([
      ["Cleaning", "Fridge check"],
    ]);
  });

  it("keeps different offsets apart", async () => {
    await remind(org.checks.fridgeCheck.id, -10);
    await remind(org.checks.cleaning.id, -5);
    await fridgeAt("09:00");
    await cleaningAt("09:00");

    await run(at("08:55"));

    expect((await namesSent()).sort()).toEqual([
      ["Cleaning"],
      ["Fridge check"],
    ]);
  });

  it("keeps different check times apart", async () => {
    await db
      .update(checkSchedules)
      .set({ scheduledTimes: ["09:00", "09:05"] })
      .where(eq(checkSchedules.id, org.schedules.cleaning.id));
    await remind(org.checks.cleaning.id, 0);
    await cleaningAt("09:00");
    await cleaningAt("09:05");

    await run(at("09:05"));

    const times = (await saved()).map(
      ({ data }) => (data as { scheduledTime: string }).scheduledTime,
    );
    expect(times.sort()).toEqual(["09:00", "09:05"]);
  });

  it("keeps locations apart", async () => {
    await remind(org.checks.cleaning.id, -10);
    await remind(org.annexChecks.cleaning.id, -10, {
      locationId: org.locations.annex.id,
    });
    await cleaningAt("09:00");
    await db.insert(checkOccurrences).values({
      locationId: org.locations.annex.id,
      checkScheduleId: org.annexChecks.cleaning.checkScheduleId,
      occurrenceDate: DAY,
      scheduledTime: "09:00",
      availableAt: at("00:00"),
      title: "Cleaning",
      checkVersionId: org.annexChecks.cleaning.versionId,
    });

    await run(at("08:50"));

    const locationsOf = async (membershipId: string) =>
      (await saved(membershipId)).map((row) => row.locationId).sort();
    expect(await locationsOf(org.admin.membershipId)).toEqual(
      [org.locations.main.id, org.locations.annex.id].sort(),
    );
    expect(await locationsOf(org.employee.membershipId)).toEqual([
      org.locations.main.id,
    ]);
  });

  it("leaves out a check that is done", async () => {
    await remind(org.checks.fridgeCheck.id, -10);
    await remind(org.checks.cleaning.id, -10);
    await fridgeAt("09:00");
    await record(await cleaningAt("09:00"));

    await run(at("08:50"));

    expect(await namesSent()).toEqual([["Fridge check"]]);
  });

  it("sends nothing when everything is done", async () => {
    await remind(org.checks.cleaning.id, -10);
    await record(await cleaningAt("09:00"));

    await run(at("08:50"));

    expect(await saved()).toEqual([]);
  });

  it("reminds while one item is open", async () => {
    await remind(org.checks.fridgeCheck.id, -10);
    const first = await fridgeAt("09:00");
    await secondFridge(first);
    await record(first);

    await run(at("08:50"));

    expect(await namesSent()).toEqual([["Fridge check"]]);
  });

  it("counts an undone record as open", async () => {
    await remind(org.checks.cleaning.id, -10);
    const occurrence = await cleaningAt("09:00");
    await record(occurrence);
    await undo(occurrence);

    await run(at("08:50"));

    expect(await namesSent()).toEqual([["Cleaning"]]);
  });

  it.each([
    ["a second early", -1, 0],
    ["on time", 0, 1],
    ["almost 15 minutes late", 15 * 60 - 1, 1],
    ["15 minutes late", 15 * 60, 0],
  ])("sends when the job runs %s: %i s", async (_, seconds, count) => {
    await remind(org.checks.cleaning.id, -10);
    await cleaningAt("09:00");

    await run(later(at("08:50"), seconds));

    expect(await saved()).toHaveLength(count);
  });

  it("sends once, however often the job runs", async () => {
    await remind(org.checks.cleaning.id, -10);
    await cleaningAt("09:00");

    await Promise.all([run(at("08:50")), run(at("08:50"))]);
    await run(at("08:51"));

    expect(await saved()).toHaveLength(1);
    expect(await saved(org.admin.membershipId)).toHaveLength(1);
  });

  it("sends once when a check is undone after its moment", async () => {
    await remind(org.checks.cleaning.id, -10);
    const occurrence = await cleaningAt("09:00");
    await record(occurrence);
    await run(at("08:50"));
    expect(await saved()).toEqual([]);

    await undo(occurrence);
    await run(at("08:52"));
    await run(at("08:53"));

    expect(await saved()).toHaveLength(1);
  });

  it("skips a reminder added after its moment", async () => {
    await remind(org.checks.cleaning.id, -10, {
      createdAt: later(at("08:50"), 30),
    });
    await cleaningAt("09:00");

    await run(at("08:51"));

    expect(await saved()).toEqual([]);
  });

  describe("follows the schedule as it is now", () => {
    const onSchedule = (change: Partial<typeof checkSchedules.$inferInsert>) =>
      db
        .update(checkSchedules)
        .set(change)
        .where(eq(checkSchedules.id, org.schedules.cleaning.id));

    it.each([
      ["its time is removed", () => onSchedule({ scheduledTimes: ["10:00"] })],
      ["its weekday is removed", () => onSchedule({ weekdays: ["friday"] })],
      ["it is stopped", () => onSchedule({ archivedAt: currentInstant() })],
      [
        "the check is deleted",
        () =>
          db
            .update(checks)
            .set({ archivedAt: currentInstant() })
            .where(eq(checks.id, org.checks.cleaning.id)),
      ],
    ])("sends nothing once %s", async (_, change) => {
      await remind(org.checks.cleaning.id, -10);
      await cleaningAt("09:00");
      await change();

      await run(at("08:50"));

      expect(await saved()).toEqual([]);
    });
  });

  it.each([
    ["opens later", { availableAt: at("08:55") }],
    ["was due already", { dueAt: at("08:00") }],
  ])("reminds of a check that %s", async (_, window) => {
    await remind(org.checks.cleaning.id, -10);
    await cleaningAt("09:00", window);

    await run(at("08:50"));

    expect(await saved()).toHaveLength(1);
  });

  it.each([
    ["before midnight for tomorrow", "00:30", 1, -60, at("23:30")],
    [
      "after midnight for yesterday",
      "23:45",
      0,
      30,
      at("00:15", addCalendarDays(DAY, 1)),
    ],
    ["a whole day before", "23:45", 1, -1440, at("23:45")],
    [
      "a whole day after",
      "00:05",
      0,
      1440,
      at("00:05", addCalendarDays(DAY, 1)),
    ],
  ])("reminds %s", async (_, time, daysOn, offset, now) => {
    await db
      .update(checkSchedules)
      .set({ scheduledTimes: [time] })
      .where(eq(checkSchedules.id, org.schedules.cleaning.id));
    await remind(org.checks.cleaning.id, offset);
    await cleaningAt(time, { occurrenceDate: addCalendarDays(DAY, daysOn) });

    await run(later(now, -1));
    expect(await saved()).toEqual([]);
    await run(now);

    expect(await saved()).toHaveLength(1);
  });

  it.each([
    ["skips the hour", "2026-03-29"],
    ["repeats the hour", "2026-10-25"],
  ])("agrees with the app about 03:30 on a night that %s", async (_, date) => {
    await db
      .update(checkSchedules)
      .set({ scheduledTimes: ["03:30"] })
      .where(eq(checkSchedules.id, org.schedules.cleaning.id));
    await remind(org.checks.cleaning.id, 0);
    await cleaningAt("03:30", { occurrenceDate: date });

    await run(later(at("03:30", date), -1));
    expect(await saved()).toEqual([]);
    await run(at("03:30", date));

    expect(await saved()).toHaveLength(1);
  });

  it("uses the check's current name", async () => {
    await remind(org.checks.cleaning.id, -10);
    await cleaningAt("09:00", { title: "Old name" });

    await run(at("08:50"));

    expect(await namesSent()).toEqual([["Cleaning"]]);
  });

  it("names a check with two schedules at the same time once", async () => {
    await remind(org.checks.cleaning.id, -10);
    const occurrence = await cleaningAt("09:00");
    const [first] = await db
      .select()
      .from(checkSchedules)
      .where(eq(checkSchedules.id, org.schedules.cleaning.id));
    const second = randomUUID();
    await db.insert(checkSchedules).values({ ...first, id: second });
    const [row] = await db
      .select()
      .from(checkOccurrences)
      .where(eq(checkOccurrences.id, occurrence));
    await db
      .insert(checkOccurrences)
      .values({ ...row, id: randomUUID(), checkScheduleId: second });

    await run(at("08:50"));

    expect(await namesSent()).toEqual([["Cleaning"]]);
  });

  describe("with a second organization", () => {
    let other: SeededOrg;

    beforeEach(async () => {
      other = await seedOrganization(db, { slug: "other" });
      await remind(org.checks.cleaning.id, -10);
      await remind(other.checks.cleaning.id, -10, { of: other });
      await cleaningAt("09:00");
      await seedOccurrence(db, other, {
        type: "cleaning",
        occurrenceDate: DAY,
        scheduledTime: "09:00",
      });
    });

    it("keeps the two apart", async () => {
      await run(at("08:50"));

      expect(await db.select().from(notifications)).toHaveLength(4);
      expect(await saved()).toMatchObject([
        { locationId: org.locations.main.id },
      ]);
      expect(await saved(other.employee.membershipId)).toMatchObject([
        { locationId: other.locations.main.id },
      ]);
    });

    it("follows each one's time zone", async () => {
      await db
        .update(organizations)
        .set({ timezone: "Europe/London" })
        .where(eq(organizations.id, other.organizationId));

      await run(at("08:50"));
      expect(await saved(other.employee.membershipId)).toEqual([]);
      expect(await saved()).toHaveLength(1);

      await run(wallClockToInstant(DAY, "08:50", "Europe/London"));
      expect(await saved(other.employee.membershipId)).toHaveLength(1);
      expect(await saved()).toHaveLength(1);
    });

    it("isn't stopped by the other's broken time zone", async () => {
      await db
        .update(organizations)
        .set({ timezone: "Not/AZone" })
        .where(eq(organizations.id, other.organizationId));

      await run(at("08:50"));

      expect(await saved()).toHaveLength(1);
      expect(await saved(other.employee.membershipId)).toEqual([]);
      expect(sentry.captureException).toHaveBeenCalledExactlyOnceWith(
        expect.any(Error),
        {
          tags: { background_task: "notify due reminders" },
          extra: { timeZone: "Not/AZone" },
        },
      );
      expect(sentry.flush).toHaveBeenCalledOnce();
    });

    it("isn't stopped when one notification fails", async () => {
      vi.spyOn(notificationService, "notify").mockRejectedValueOnce(
        new Error("one failed"),
      );

      await run(at("08:50"));
      expect(await db.select().from(notifications)).toHaveLength(2);
      expect(sentry.captureException).toHaveBeenCalledOnce();

      // The next run catches up with the one that failed.
      await run(at("08:51"));
      expect(await db.select().from(notifications)).toHaveLength(4);
    });
  });

  describe("in the every-minute job", () => {
    const runJob = async (secret?: string) => {
      const response = await apiRequest("/internal/notifications/send", {
        headers: secret ? { Authorization: `Bearer ${secret}` } : {},
      });
      await settleBackground();
      return response;
    };

    const titlesPushed = () =>
      sendNotification.mock.calls.map(
        ([, payload]) => (JSON.parse(payload as string) as PushPayload).title,
      );

    beforeEach(async () => {
      const now = currentInstant();
      const time = zonedTimeString(now, TZ);
      await db
        .update(checkSchedules)
        .set({ scheduledTimes: [time] })
        .where(eq(checkSchedules.id, org.schedules.cleaning.id));
      await remind(org.checks.cleaning.id, 0);
      await cleaningAt(time, { occurrenceDate: zonedDateString(now, TZ) });
      await db.insert(pushSubscriptions).values({
        userId: org.employee.userId,
        endpoint: "https://fcm.googleapis.com/fcm/send/phone",
        p256dh: "p256dh",
        auth: "auth",
        locale: "en",
      });
    });

    it("reminds and pushes in one run, and only once", async () => {
      expect((await runJob(CRON_SECRET)).status).toBe(200);
      expect(titlesPushed()).toEqual(["Cleaning"]);

      expect((await runJob(CRON_SECRET)).status).toBe(200);
      expect(titlesPushed()).toEqual(["Cleaning"]);
    });

    it("still sends what is waiting when reminders fail", async () => {
      await dueReminderService.notifyDue(db);
      await settleBackground();
      sendNotification.mockClear();
      await db
        .update(notificationDeliveries)
        .set({ sentAt: null, nextAttemptAt: LONG_AGO });
      vi.spyOn(dueReminderRepository, "findTimeZones").mockRejectedValue(
        new Error("reminders failed"),
      );

      const response = await runJob(CRON_SECRET);

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ sent: 1 });
      expect(titlesPushed()).toEqual(["Cleaning"]);
      expect(sentry.captureException).toHaveBeenCalledOnce();
    });

    it("does nothing without the cron secret", async () => {
      expect((await runJob()).status).toBe(401);

      expect(await saved()).toEqual([]);
      expect(sendNotification).not.toHaveBeenCalled();
    });
  });
});
