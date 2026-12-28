import {
  addCalendarDays,
  checkResponseSchema,
  getWeekdayFromDate,
  zonedDateString,
  zonedMinutesOfDay,
  currentInstant,
} from "@haccp/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, type DbClient } from "../../src/core/db/client.js";
import {
  checkOccurrences,
  checkRecords,
  checkSchedules,
} from "../../src/core/db/schema/index.js";
import {
  addSchedule,
  createCheck,
  saveCheck,
  type ScheduleDraft,
} from "./harness/checks.js";
import {
  CLEANING_DEFINITION,
  FRIDGE_FIELD_ID,
  recordContextFor,
  seedOrganization,
  type SeededOrg,
  type TwoTenantWorld,
} from "./harness/fixtures.js";
import { apiRequest, asAdmin, asEmployee } from "./harness/request.js";

const TZ = "Europe/Sofia";
const CRON_SECRET = process.env.CRON_SECRET ?? "test-cron-secret-integration";

function todayLocal(): string {
  return zonedDateString(currentInstant(), TZ);
}

/** A HH:MM strictly before "now" today (half the elapsed local minutes) — deterministic regardless of run time. */
function pastTimeToday(): string {
  const minutes = Math.floor(zonedMinutesOfDay(currentInstant(), TZ) / 2);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

async function materialize(): Promise<Response> {
  return apiRequest("/internal/check-occurrences/materialize", {
    method: "GET",
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
  });
}

async function findOccurrence(
  checkScheduleId: string,
  occurrenceDate: string,
  scheduledTime: string,
) {
  const [row] = await db
    .select()
    .from(checkOccurrences)
    .where(
      and(
        eq(checkOccurrences.checkScheduleId, checkScheduleId),
        eq(checkOccurrences.occurrenceDate, occurrenceDate),
        eq(checkOccurrences.scheduledTime, scheduledTime),
      ),
    );
  return row ?? null;
}

/** Any record — voided or not — locks its occurrence against reconciliation. */
async function recordOccurrence(
  world: SeededOrg,
  occurrence: { id: string; checkVersionId: string },
  options: { voided?: boolean; client?: DbClient } = {},
): Promise<void> {
  await (options.client ?? db).insert(checkRecords).values({
    ...(await recordContextFor(db, occurrence.id)),
    values: {},
    result: "not_evaluated",
    createdByUserId: world.admin.userId,
    recordedAt: currentInstant(),
    recordedByUserId: world.admin.userId,
    ...(options.voided
      ? { voidedAt: currentInstant(), voidedByUserId: world.admin.userId }
      : {}),
  });
}

/** Settles once `request` is answered, or a query of this database is stuck behind a lock. */
async function answeredOrBlocked(request: Promise<Response>): Promise<void> {
  let answered = false;
  void request.then(() => {
    answered = true;
  });

  await expect
    .poll(
      async () => {
        const [{ waiting }] = await db.execute<{ waiting: number }>(sql`
          SELECT count(*)::int AS waiting FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'
        `);
        return answered || waiting > 0;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
}

/** Saves the cleaning check with its one schedule changed by `overrides`. */
function saveCleaningSchedule(
  world: SeededOrg,
  overrides: Partial<ScheduleDraft> = {},
): Promise<Response> {
  return saveCheck(
    asAdmin(world),
    world.locations.main.id,
    world.checks.cleaning.id,
    {
      schedules: [
        {
          id: world.schedules.cleaning.id,
          weekdays: [
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
            "sunday",
          ],
          scheduledTimes: ["09:00"],
          ...overrides,
        },
      ],
    },
  );
}

async function findOccurrencesBySchedule(checkScheduleId: string) {
  return db
    .select()
    .from(checkOccurrences)
    .where(eq(checkOccurrences.checkScheduleId, checkScheduleId));
}

/**
 * `seedOrganization` inserts schedules at "now", so any scheduled time earlier
 * today than the real run time is legitimately cut off. Backdating lets tests
 * that aren't specifically about the cutoff generate a full, deterministic
 * 14-day window regardless of what time the suite happens to run.
 */
async function backdateSeededSchedules(world: SeededOrg): Promise<void> {
  await db
    .update(checkSchedules)
    .set({ createdAt: Temporal.Instant.from("2020-01-01T00:00:00Z") })
    .where(
      inArray(checkSchedules.id, [
        world.schedules.temperature.id,
        world.schedules.cleaning.id,
      ]),
    );
}

describe("Check occurrence materialization — daily job", () => {
  let world: SeededOrg;

  beforeEach(async () => {
    world = await seedOrganization(db);
    await backdateSeededSchedules(world);
  });

  it("materializes every desired slot for the current 14-day window", async () => {
    const response = await materialize();
    expect(response.status).toBe(200);

    const rows = await findOccurrencesBySchedule(
      world.schedules.temperature.id,
    );
    // Weekdays cover every day, one scheduled time -> exactly 14 rows.
    expect(rows).toHaveLength(14);
    expect(rows.map((r) => r.occurrenceDate).sort()).toEqual(
      Array.from({ length: 14 }, (_, i) =>
        addCalendarDays(todayLocal(), i),
      ).sort(),
    );
  });

  it("repeated generation creates no duplicates", async () => {
    await materialize();
    const first = await findOccurrencesBySchedule(
      world.schedules.temperature.id,
    );

    const second = await materialize();
    expect(second.status).toBe(200);
    const after = await findOccurrencesBySchedule(
      world.schedules.temperature.id,
    );

    expect(after).toHaveLength(first.length);
    expect(after.map((r) => r.id).sort()).toEqual(
      first.map((r) => r.id).sort(),
    );
  });

  it("restores a past-due occurrence a delayed run missed, when the schedule existed before dueAt", async () => {
    const weekday = getWeekdayFromDate(todayLocal());
    const [longLivedSchedule] = await db
      .insert(checkSchedules)
      .values({
        locationId: world.locations.main.id,
        checkId: world.checks.cleaning.id,
        weekdays: [weekday],
        scheduledTimes: [pastTimeToday()],
        createdAt: currentInstant().subtract({
          milliseconds: 24 * 60 * 60 * 1000,
        }), // created yesterday
      })
      .returning();

    const response = await materialize();
    expect(response.status).toBe(200);

    const occurrence = await findOccurrence(
      longLivedSchedule.id,
      todayLocal(),
      pastTimeToday(),
    );
    expect(occurrence).not.toBeNull();
    expect(occurrence.dueAt!.epochMilliseconds).toBeLessThan(
      currentInstant().epochMilliseconds,
    );
  });

  it("materializes at every location of an organization", async () => {
    const response = await materialize();
    expect(response.status).toBe(200);

    const atMain = await findOccurrencesBySchedule(world.schedules.cleaning.id);
    const atAnnex = await findOccurrencesBySchedule(
      world.annexChecks.cleaning.checkScheduleId,
    );
    expect(atMain.length).toBeGreaterThan(0);
    expect(atAnnex.length).toBeGreaterThan(0);
    expect(
      atAnnex.every((row) => row.locationId === world.locations.annex.id),
    ).toBe(true);
  });

  it("reaches only locations belonging to each organization", async () => {
    const two: TwoTenantWorld = {
      alpha: world,
      beta: await seedOrganization(db, { slug: "beta" }),
    };

    const response = await materialize();
    expect(response.status).toBe(200);

    for (const org of [two.alpha, two.beta]) {
      const rows = await findOccurrencesBySchedule(
        org.schedules.temperature.id,
      );
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.locationId).toBe(org.locations.main.id);
      }
    }
  });
});

describe("Check occurrence materialization — cron secret", () => {
  it("rejects a request with no Authorization header", async () => {
    const response = await apiRequest(
      "/internal/check-occurrences/materialize",
    );
    expect(response.status).toBe(401);
  });

  it("rejects a request with the wrong secret", async () => {
    const response = await apiRequest(
      "/internal/check-occurrences/materialize",
      {
        headers: { Authorization: "Bearer wrong-secret" },
      },
    );
    expect(response.status).toBe(401);
  });

  it("accepts a request with the correct secret and returns a summary", async () => {
    const response = await materialize();
    expect(response.status).toBe(200);

    const body = (await response.json()) as Record<string, number>;
    for (const key of [
      "organizations",
      "processed",
      "created",
      "updated",
      "replaced",
      "deleted",
    ]) {
      expect(typeof body[key]).toBe("number");
    }
  });
});

describe("Check occurrence materialization — configuration writes", () => {
  let world: SeededOrg;

  beforeEach(async () => {
    world = await seedOrganization(db);
    await backdateSeededSchedules(world);
  });

  it("a successful schedule creation synchronously produces its applicable occurrence, ready for Today", async () => {
    const weekday = getWeekdayFromDate(todayLocal());
    const created = await addSchedule(
      asAdmin(world),
      world.locations.main.id,
      world.checks.cleaning.id,
      { weekdays: [weekday], scheduledTimes: ["23:59"] },
    );

    const occurrence = await findOccurrence(created.id, todayLocal(), "23:59");
    expect(occurrence).not.toBeNull();
  });

  it("does not invent a retroactive occurrence for a due time before the schedule was created", async () => {
    const weekday = getWeekdayFromDate(todayLocal());
    const created = await addSchedule(
      asAdmin(world),
      world.locations.main.id,
      world.checks.cleaning.id,
      { weekdays: [weekday], scheduledTimes: [pastTimeToday()] },
    );

    const todayOccurrence = await findOccurrence(
      created.id,
      todayLocal(),
      pastTimeToday(),
    );
    expect(todayOccurrence).toBeNull();

    // weekdays is [today's weekday] only, so the next matching slot is 7 days out.
    const nextWeekOccurrence = await findOccurrence(
      created.id,
      addCalendarDays(todayLocal(), 7),
      pastTimeToday(),
    );
    expect(nextWeekOccurrence).not.toBeNull();
  });

  it("archiving a schedule removes its future unrecorded occurrences, but leaves a protected one", async () => {
    await materialize();
    const before = await findOccurrencesBySchedule(world.schedules.cleaning.id);
    expect(before.length).toBeGreaterThan(1);

    // Force one occurrence to already be due, independent of real wall-clock time.
    const protectedRow = before[0];
    await db
      .update(checkOccurrences)
      .set({
        dueAt: currentInstant().subtract({ milliseconds: 60 * 60 * 1000 }),
      })
      .where(eq(checkOccurrences.id, protectedRow.id));

    const response = await saveCheck(
      asAdmin(world),
      world.locations.main.id,
      world.checks.cleaning.id,
      { schedules: [] },
    );
    expect(response.status).toBe(200);

    const after = await findOccurrencesBySchedule(world.schedules.cleaning.id);
    expect(after.map((row) => row.id)).toEqual([protectedRow.id]);
  });

  it("a target rename or range change updates only unrecorded occurrences in place", async () => {
    await materialize();

    const protectedRow = await findOccurrence(
      world.schedules.temperature.id,
      todayLocal(),
      "08:00",
    );
    const futureDate = addCalendarDays(todayLocal(), 2);
    const futureRowBefore = await findOccurrence(
      world.schedules.temperature.id,
      futureDate,
      "08:00",
    );
    expect(protectedRow).not.toBeNull();
    expect(futureRowBefore).not.toBeNull();

    // A record is what locks values in now — an already-open but unrecorded occurrence
    // would otherwise get corrected to the new target name and limits.
    await recordOccurrence(world, protectedRow);

    const renamed = await apiRequest(
      `/locations/${world.locations.main.id}/targets/${world.targets.fridge.id}`,
      {
        method: "PATCH",
        actor: asAdmin(world),
        body: JSON.stringify({
          name: "Fridge 1 (relabeled)",
          kind: "equipment",
        }),
      },
    );
    expect(renamed.status).toBe(200);

    const overridden = await apiRequest(
      `/locations/${world.locations.main.id}/targets/${world.targets.fridge.id}`,
      {
        method: "PATCH",
        actor: asAdmin(world),
        body: JSON.stringify({
          name: "Fridge 1 (relabeled)",
          kind: "equipment",
          limits: { temperature: { min: -2, max: 6 } },
        }),
      },
    );
    expect(overridden.status).toBe(200);

    const protectedAfter = await findOccurrence(
      world.schedules.temperature.id,
      todayLocal(),
      "08:00",
    );
    expect(protectedAfter.id).toBe(protectedRow.id);
    expect(protectedAfter.targetName).toBe("Fridge 1");
    expect(protectedAfter.resolvedLimits).toEqual({
      [FRIDGE_FIELD_ID]: { min: 0, max: 5 },
    });

    const futureAfter = await findOccurrence(
      world.schedules.temperature.id,
      futureDate,
      "08:00",
    );
    expect(futureAfter).not.toBeNull();
    expect(futureAfter.id).toBe(futureRowBefore.id);
    expect(futureAfter.targetName).toBe("Fridge 1 (relabeled)");
    expect(futureAfter.resolvedLimits).toEqual({
      [FRIDGE_FIELD_ID]: { min: -2, max: 6 },
    });
  });

  it("a check opened before a rename can still be recorded", async () => {
    await materialize();
    const opened = await findOccurrence(
      world.schedules.temperature.id,
      todayLocal(),
      "08:00",
    );

    const renamed = await apiRequest(
      `/locations/${world.locations.main.id}/targets/${world.targets.fridge.id}`,
      {
        method: "PATCH",
        actor: asAdmin(world),
        body: JSON.stringify({
          name: "Fridge 1 (relabeled)",
          kind: "equipment",
        }),
      },
    );
    expect(renamed.status).toBe(200);

    const response = await apiRequest(
      `/locations/${world.locations.main.id}/today/occurrences/${opened.id}/record`,
      {
        method: "POST",
        actor: asEmployee(world),
        body: JSON.stringify({ values: { [FRIDGE_FIELD_ID]: 3 } }),
      },
    );
    expect(response.status).toBe(201);
    const [record] = await db
      .select()
      .from(checkRecords)
      .where(eq(checkRecords.occurrenceId, opened.id));
    expect(record.targetName).toBe("Fridge 1 (relabeled)");
  });

  it("leaves an occurrence alone when its record is saved while a rename runs", async () => {
    await materialize();
    const slot = (date: string) =>
      findOccurrence(world.schedules.temperature.id, date, "08:00");
    const futureDate = addCalendarDays(todayLocal(), 2);
    const beingRecorded = await slot(todayLocal());
    const unrecorded = await slot(futureDate);

    let rename: Promise<Response> | undefined;
    await db.transaction(async (tx) => {
      await recordOccurrence(world, beingRecorded, { client: tx });
      rename = apiRequest(
        `/locations/${world.locations.main.id}/targets/${world.targets.fridge.id}`,
        {
          method: "PATCH",
          actor: asAdmin(world),
          body: JSON.stringify({
            name: "Fridge 1 (relabeled)",
            kind: "equipment",
            limits: { temperature: { min: -2, max: 6 } },
          }),
        },
      );
      await answeredOrBlocked(rename);
    });
    expect((await rename!).status).toBe(200);

    expect(await slot(todayLocal())).toMatchObject({
      id: beingRecorded.id,
      targetName: "Fridge 1",
      resolvedLimits: { [FRIDGE_FIELD_ID]: { min: 0, max: 5 } },
    });
    expect(await slot(futureDate)).toMatchObject({
      id: unrecorded.id,
      targetName: "Fridge 1 (relabeled)",
      resolvedLimits: { [FRIDGE_FIELD_ID]: { min: -2, max: 6 } },
    });
  });

  it("lets one schedule check a room, its components and equipment, labelling components with the room and snapshotting each item's room", async () => {
    const actor = asAdmin(world);
    const targetsPath = `/locations/${world.locations.main.id}/targets`;
    const post = async (path: string, body: unknown) => {
      const response = await apiRequest(path, {
        method: "POST",
        actor,
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(201);
      return (await response.json()) as { id: string };
    };

    const kitchen = await post(targetsPath, {
      name: "Kitchen 2",
      kind: "area",
    });
    const bar = await post(targetsPath, { name: "Bar", kind: "area" });
    const kitchenWalls = await post(targetsPath, {
      name: "Walls",
      kind: "component",
      parentId: kitchen.id,
    });
    const barWalls = await post(targetsPath, {
      name: "Walls",
      kind: "component",
      parentId: bar.id,
    });
    const slicer = await post(targetsPath, {
      name: "Slicer",
      kind: "equipment",
      parentId: kitchen.id,
    });
    const check = await createCheck(actor, world.locations.main.id, {
      name: "Surface cleaning",
      category: "cleaning",
      appliesTo: "per_item",
      definition: CLEANING_DEFINITION,
      schedules: [
        {
          weekdays: [
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
            "sunday",
          ],
          scheduledTimes: ["22:00"],
          targets: [
            { targetId: kitchen.id },
            { targetId: kitchenWalls.id },
            { targetId: barWalls.id },
            { targetId: slicer.id },
            { targetId: world.targets.fridge.id },
          ],
        },
      ],
    });
    const schedule = check.schedules[0];

    const futureDate = addCalendarDays(todayLocal(), 2);
    const upcoming = async () =>
      (await findOccurrencesBySchedule(schedule.id)).filter(
        (row) => row.occurrenceDate === futureDate,
      );
    const snapshots = async () =>
      (await upcoming())
        .map((row) => [row.targetAreaName, row.targetName])
        .sort((x, y) => x.join(",").localeCompare(y.join(",")));

    expect(await snapshots()).toEqual([
      [null, world.targets.fridge.name],
      ["Bar", "Walls"],
      ["Kitchen 2", "Kitchen 2"],
      ["Kitchen 2", "Slicer"],
      ["Kitchen 2", "Walls"],
    ]);
    expect(
      (await upcoming()).find((row) => row.targetName === "Slicer")
        ?.targetAreaId,
    ).toBe(kitchen.id);

    const renamed = await apiRequest(`${targetsPath}/${kitchen.id}`, {
      method: "PATCH",
      actor,
      body: JSON.stringify({ name: "Main kitchen", kind: "area" }),
    });
    expect(renamed.status).toBe(200);

    expect(await snapshots()).toEqual([
      [null, world.targets.fridge.name],
      ["Bar", "Walls"],
      ["Main kitchen", "Main kitchen"],
      ["Main kitchen", "Slicer"],
      ["Main kitchen", "Walls"],
    ]);

    const slicerRow = async () =>
      (await upcoming()).find((row) => row.targetName === "Slicer");
    const beforeMove = await slicerRow();
    const moved = await apiRequest(`${targetsPath}/${slicer.id}`, {
      method: "PATCH",
      actor,
      body: JSON.stringify({
        name: "Slicer",
        kind: "equipment",
        parentId: bar.id,
      }),
    });
    expect(moved.status).toBe(200);

    expect(await slicerRow()).toMatchObject({
      id: beforeMove!.id,
      targetAreaId: bar.id,
      targetAreaName: "Bar",
    });
  });

  it("materializes one occurrence per target per slot, with each target's limits", async () => {
    const created = await apiRequest(
      `/locations/${world.locations.main.id}/targets`,
      {
        method: "POST",
        actor: asAdmin(world),
        body: JSON.stringify({
          name: "Fish fridge",
          kind: "equipment",
          limits: { temperature: { min: 0, max: 2 } },
        }),
      },
    );
    const fishFridge = (await created.json()) as { id: string };

    const response = await saveCheck(
      asAdmin(world),
      world.locations.main.id,
      world.checks.fridgeCheck.id,
      {
        schedules: [
          {
            id: world.schedules.temperature.id,
            weekdays: [
              "monday",
              "tuesday",
              "wednesday",
              "thursday",
              "friday",
              "saturday",
              "sunday",
            ],
            scheduledTimes: ["08:00"],
            targets: [
              { targetId: world.targets.fridge.id },
              { targetId: fishFridge.id },
            ],
          },
        ],
      },
    );
    expect(response.status).toBe(200);

    const futureDate = addCalendarDays(todayLocal(), 2);
    const rows = (
      await findOccurrencesBySchedule(world.schedules.temperature.id)
    ).filter((row) => row.occurrenceDate === futureDate);

    expect(
      rows
        .map((row) => ({
          targetName: row.targetName,
          limits: row.resolvedLimits,
        }))
        .sort((a, b) => a.targetName!.localeCompare(b.targetName!)),
    ).toEqual([
      {
        targetName: "Fish fridge",
        limits: { [FRIDGE_FIELD_ID]: { min: 0, max: 2 } },
      },
      {
        targetName: "Fridge 1",
        limits: { [FRIDGE_FIELD_ID]: { min: 0, max: 5 } },
      },
    ]);
  });

  it("archiving a target retires its future unrecorded occurrences", async () => {
    await materialize();
    const futureDate = addCalendarDays(todayLocal(), 2);
    expect(
      await findOccurrence(world.schedules.temperature.id, futureDate, "08:00"),
    ).not.toBeNull();

    const response = await apiRequest(
      `/locations/${world.locations.main.id}/targets/${world.targets.fridge.id}`,
      { method: "DELETE", actor: asAdmin(world) },
    );
    expect(response.status).toBe(204);

    const futureRows = (
      await findOccurrencesBySchedule(world.schedules.temperature.id)
    ).filter((row) => row.occurrenceDate === futureDate);
    // The schedule has no targets left, so it falls back to one untargeted check per slot.
    expect(futureRows.map((row) => row.targetId)).toEqual([null]);
  });

  it("a new check version moves future unrecorded occurrences to it and leaves recorded ones", async () => {
    await materialize();

    const protectedRow = await findOccurrence(
      world.schedules.cleaning.id,
      todayLocal(),
      "09:00",
    );
    await recordOccurrence(world, protectedRow);

    const response = await saveCheck(
      asAdmin(world),
      world.locations.main.id,
      world.checks.cleaning.id,
      {
        definition: {
          ...CLEANING_DEFINITION,
          fields: [
            ...CLEANING_DEFINITION.fields,
            {
              id: "note",
              type: "text",
              label: "Note",
              required: false,
              multiline: true,
            },
          ],
        },
      },
    );
    expect(response.status).toBe(200);
    const published = checkResponseSchema.parse(await response.json()).check;

    const protectedAfter = await findOccurrence(
      world.schedules.cleaning.id,
      todayLocal(),
      "09:00",
    );
    expect(protectedAfter.checkVersionId).toBe(world.checks.cleaning.versionId);

    const futureAfter = await findOccurrence(
      world.schedules.cleaning.id,
      addCalendarDays(todayLocal(), 2),
      "09:00",
    );
    expect(futureAfter.checkVersionId).toBe(published.latestVersion.id);
  });

  it("an organization timezone change updates only future unrecorded occurrences in place", async () => {
    await materialize();

    const protectedRow = await findOccurrence(
      world.schedules.cleaning.id,
      todayLocal(),
      "09:00",
    );
    const futureDate = addCalendarDays(todayLocal(), 2);
    const futureRowBefore = await findOccurrence(
      world.schedules.cleaning.id,
      futureDate,
      "09:00",
    );
    expect(protectedRow).not.toBeNull();
    expect(futureRowBefore).not.toBeNull();

    // A record is what locks values in now — an already-open but unrecorded occurrence
    // would otherwise get recomputed under the new timezone.
    await recordOccurrence(world, protectedRow);

    const response = await apiRequest("/organizations/current", {
      method: "PATCH",
      actor: asAdmin(world),
      body: JSON.stringify({ timezone: "America/New_York" }),
    });
    expect(response.status).toBe(200);

    const protectedAfter = await findOccurrence(
      world.schedules.cleaning.id,
      todayLocal(),
      "09:00",
    );
    expect(protectedAfter.id).toBe(protectedRow.id);
    expect(protectedAfter.availableAt.epochMilliseconds).toBe(
      protectedRow.availableAt.epochMilliseconds,
    );

    const futureAfter = await findOccurrence(
      world.schedules.cleaning.id,
      futureDate,
      "09:00",
    );
    expect(futureAfter).not.toBeNull();
    // Untargeted: the slot is found again only because NULL target ids are not distinct.
    expect(futureRowBefore.targetId).toBeNull();
    expect(futureAfter.id).toBe(futureRowBefore.id);
    expect(futureAfter.availableAt.epochMilliseconds).not.toBe(
      futureRowBefore.availableAt.epochMilliseconds,
    );
  });

  it("stores a schedule's completion window and snapshots availableAt/dueAt onto new occurrences", async () => {
    const response = await saveCleaningSchedule(world, {
      completionOpensBeforeMinutes: 30,
      completionDueAfterMinutes: 60,
    });
    expect(response.status).toBe(200);
    const [saved] = checkResponseSchema.parse(await response.json()).schedules;
    expect(saved?.completionOpensBeforeMinutes).toBe(30);
    expect(saved?.completionDueAfterMinutes).toBe(60);

    const futureDate = addCalendarDays(todayLocal(), 2);
    const occurrence = await findOccurrence(
      world.schedules.cleaning.id,
      futureDate,
      "09:00",
    );
    expect(occurrence).not.toBeNull();

    const scheduledInstant = occurrence.dueAt!.subtract({
      milliseconds: 60 * 60 * 1000,
    });
    expect(occurrence.availableAt.epochMilliseconds).toBe(
      scheduledInstant.epochMilliseconds - 30 * 60 * 1000,
    );
  });

  it("a Never overdue window is stored as a null dueAt on newly materialized occurrences", async () => {
    const response = await saveCleaningSchedule(world, {
      completionOpensBeforeMinutes: 1440,
      completionDueAfterMinutes: null,
    });
    expect(response.status).toBe(200);

    const futureDate = addCalendarDays(todayLocal(), 2);
    const occurrence = await findOccurrence(
      world.schedules.cleaning.id,
      futureDate,
      "09:00",
    );
    expect(occurrence).not.toBeNull();
    expect(occurrence.dueAt).toBeNull();
  });

  it("a completion window change updates only unrecorded occurrences in place", async () => {
    await materialize();

    const protectedRow = await findOccurrence(
      world.schedules.cleaning.id,
      todayLocal(),
      "09:00",
    );
    const futureDate = addCalendarDays(todayLocal(), 2);
    const futureRowBefore = await findOccurrence(
      world.schedules.cleaning.id,
      futureDate,
      "09:00",
    );
    expect(protectedRow).not.toBeNull();
    expect(futureRowBefore).not.toBeNull();

    // A record is what locks values in now, regardless of whether the window already opened.
    await recordOccurrence(world, protectedRow);

    const response = await saveCleaningSchedule(world, {
      completionOpensBeforeMinutes: 15,
      completionDueAfterMinutes: 30,
    });
    expect(response.status).toBe(200);

    const protectedAfter = await findOccurrence(
      world.schedules.cleaning.id,
      todayLocal(),
      "09:00",
    );
    expect(protectedAfter.id).toBe(protectedRow.id);
    expect(protectedAfter.dueAt!.epochMilliseconds).toBe(
      protectedRow.dueAt!.epochMilliseconds,
    );

    const futureAfter = await findOccurrence(
      world.schedules.cleaning.id,
      futureDate,
      "09:00",
    );
    expect(futureAfter).not.toBeNull();
    expect(futureRowBefore.targetId).toBeNull();
    expect(futureAfter.id).toBe(futureRowBefore.id);
    expect(futureAfter.availableAt.epochMilliseconds).not.toBe(
      futureRowBefore.availableAt.epochMilliseconds,
    );
  });

  it("corrects an already-open, unrecorded occurrence's window when the schedule narrows it", async () => {
    // Regression for a stale-window bug: the default (1440-minute) window opens at the start
    // of the local day, so today's occurrence is already "open" by the time an admin narrows
    // the window same-day. With no record on it yet, the narrower window must still apply —
    // it must not stay frozen at the wide window it happened to materialize under.
    await materialize();

    const beforeRow = await findOccurrence(
      world.schedules.cleaning.id,
      todayLocal(),
      "09:00",
    );
    expect(beforeRow).not.toBeNull();
    expect(beforeRow.availableAt.epochMilliseconds).toBeLessThanOrEqual(
      currentInstant().epochMilliseconds,
    );

    const response = await saveCleaningSchedule(world, {
      completionOpensBeforeMinutes: 15,
      completionDueAfterMinutes: 30,
    });
    expect(response.status).toBe(200);

    const afterRow = await findOccurrence(
      world.schedules.cleaning.id,
      todayLocal(),
      "09:00",
    );
    expect(afterRow).not.toBeNull();
    expect(afterRow.id).toBe(beforeRow.id);
    expect(afterRow.availableAt.epochMilliseconds).not.toBe(
      beforeRow.availableAt.epochMilliseconds,
    );
  });

  it("leaves a recorded occurrence — including a voided one — unchanged despite a stale slot", async () => {
    await materialize();

    const futureDate = addCalendarDays(todayLocal(), 2);
    const recordedRow = await findOccurrence(
      world.schedules.cleaning.id,
      futureDate,
      "09:00",
    );
    const voidedDate = addCalendarDays(todayLocal(), 3);
    const voidedRow = await findOccurrence(
      world.schedules.cleaning.id,
      voidedDate,
      "09:00",
    );
    expect(recordedRow).not.toBeNull();
    expect(voidedRow).not.toBeNull();

    await recordOccurrence(world, recordedRow);
    await recordOccurrence(world, voidedRow, { voided: true });

    // Schedules are named after their check, so renaming the check is what renames a schedule.
    const response = await saveCheck(
      asAdmin(world),
      world.locations.main.id,
      world.checks.cleaning.id,
      { name: "Deep cleaning", category: "cleaning", appliesTo: "location" },
    );
    expect(response.status).toBe(200);

    const recordedAfter = await findOccurrence(
      world.schedules.cleaning.id,
      futureDate,
      "09:00",
    );
    const voidedAfter = await findOccurrence(
      world.schedules.cleaning.id,
      voidedDate,
      "09:00",
    );
    const upcomingAfter = await findOccurrence(
      world.schedules.cleaning.id,
      addCalendarDays(todayLocal(), 4),
      "09:00",
    );

    expect(recordedAfter.id).toBe(recordedRow.id);
    expect(recordedAfter.title).toBe(world.schedules.cleaning.title);
    expect(voidedAfter.id).toBe(voidedRow.id);
    expect(voidedAfter.title).toBe(world.schedules.cleaning.title);
    expect(upcomingAfter.title).toBe("Deep cleaning");
  });
});
