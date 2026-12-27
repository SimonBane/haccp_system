import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  checkVersions,
  checks,
  locations,
  notificationSettings,
  notificationWorkingHours,
  organizationMemberLocations,
  organizationMemberships,
  targets,
  checkOccurrences,
  checkRecordReadings,
  checkRecords,
  checkSchedules,
  checkScheduleTargets,
  reminders,
  users,
  type NewReminder,
} from "../../src/core/db/schema/index.js";
import {
  EMPLOYEE_POSITION_MAX_LENGTH,
  CHECK_NAME_MAX_LENGTH,
  ORG_ROLE,
  TARGET_NAME_MAX_LENGTH,
  currentInstant,
} from "@haccp/shared";
import { PG_ERROR, postgresErrorCode } from "./harness/db.js";
import {
  FRIDGE_FIELD_ID,
  recordContextFor,
  seedOccurrence,
  seedTwoTenants,
  type TwoTenantWorld,
} from "./harness/fixtures.js";

/**
 * Invariants the database enforces without application code, so a service bug or a
 * direct query still cannot produce a cross-tenant row. SQLSTATE, not message text.
 */
describe("database constraints", () => {
  let world: TwoTenantWorld;

  beforeEach(async () => {
    world = await seedTwoTenants(db);
  });

  async function codeFor(operation: Promise<unknown>): Promise<string | null> {
    try {
      await operation;
      return null;
    } catch (error) {
      return postgresErrorCode(error);
    }
  }

  async function seedRecord() {
    const occurrenceId = await seedOccurrence(db, world.alpha, {
      type: "cleaning",
      occurrenceDate: "2026-03-02",
    });
    const [record] = await db
      .insert(checkRecords)
      .values({
        ...(await recordContextFor(db, occurrenceId)),
        values: {},
        result: "pass",
        createdByUserId: world.alpha.admin.userId,
        recordedAt: currentInstant(),
        recordedByUserId: world.alpha.admin.userId,
      })
      .returning({ id: checkRecords.id });

    return { id: record.id, occurrenceId };
  }

  it("refuses to assign a membership to another organization's location", async () => {
    // The composite (location_id, organization_id) FK: the pair must exist together.
    const code = await codeFor(
      db.insert(organizationMemberLocations).values({
        membershipId: world.alpha.employee.membershipId,
        locationId: world.beta.locations.main.id,
        organizationId: world.alpha.organizationId,
      }),
    );

    expect(code).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("allows the same assignment within one organization", async () => {
    const code = await codeFor(
      db.insert(organizationMemberLocations).values({
        membershipId: world.alpha.employee.membershipId,
        locationId: world.alpha.locations.annex.id,
        organizationId: world.alpha.organizationId,
      }),
    );

    expect(code).toBeNull();
  });

  it("permits only one default location per organization", async () => {
    const code = await codeFor(
      db.insert(locations).values({
        organizationId: world.alpha.organizationId,
        name: "Second default",
        isDefault: true,
      }),
    );

    expect(code).toBe(PG_ERROR.UNIQUE_VIOLATION);
  });

  it("lets a second organization have its own default location", async () => {
    // The partial unique index is per organization, not global.
    const [alphaDefaults, betaDefaults] = await Promise.all([
      db.query.locations.findMany({
        where: (row, { and, eq }) =>
          and(
            eq(row.organizationId, world.alpha.organizationId),
            eq(row.isDefault, true),
          ),
      }),
      db.query.locations.findMany({
        where: (row, { and, eq }) =>
          and(
            eq(row.organizationId, world.beta.organizationId),
            eq(row.isDefault, true),
          ),
      }),
    ]);

    expect(alphaDefaults).toHaveLength(1);
    expect(betaDefaults).toHaveLength(1);
  });

  it("rejects duplicate active target names within a location but not across locations", async () => {
    const duplicate = await codeFor(
      db.insert(targets).values({
        locationId: world.alpha.locations.main.id,
        kind: "equipment",
        name: world.alpha.targets.fridge.name,
      }),
    );

    expect(duplicate).toBe(PG_ERROR.UNIQUE_VIOLATION);

    const sameNameElsewhere = await codeFor(
      db.insert(targets).values({
        locationId: world.alpha.locations.annex.id,
        kind: "equipment",
        name: world.alpha.targets.fridge.name,
      }),
    );

    expect(sameNameElsewhere).toBeNull();
  });

  it("refuses a component outside an area", async () => {
    const code = await codeFor(
      db.insert(targets).values({
        locationId: world.alpha.locations.main.id,
        kind: "component",
        name: "Walls",
      }),
    );

    expect(code).toBe(PG_ERROR.CHECK_VIOLATION);
  });

  it("scopes component names to their area and keeps them apart from other names", async () => {
    const [kitchen, bar] = await db
      .insert(targets)
      .values([
        {
          locationId: world.alpha.locations.main.id,
          kind: "area",
          name: "Kitchen",
        },
        {
          locationId: world.alpha.locations.main.id,
          kind: "area",
          name: "Bar",
        },
      ])
      .returning();
    const component = (parentId: string, name = "Walls") =>
      db.insert(targets).values({
        locationId: world.alpha.locations.main.id,
        kind: "component",
        name,
        parentId,
      });

    expect(await codeFor(component(kitchen.id))).toBeNull();
    expect(await codeFor(component(bar.id))).toBeNull();
    expect(await codeFor(component(kitchen.id))).toBe(
      PG_ERROR.UNIQUE_VIOLATION,
    );
    expect(
      await codeFor(component(kitchen.id, world.alpha.targets.fridge.name)),
    ).toBeNull();
  });

  it("frees an archived target's name for a new one", async () => {
    await db
      .update(targets)
      .set({ archivedAt: currentInstant() })
      .where(sql`${targets.id} = ${world.alpha.targets.fridge.id}`);

    const code = await codeFor(
      db.insert(targets).values({
        locationId: world.alpha.locations.main.id,
        kind: "equipment",
        name: world.alpha.targets.fridge.name,
      }),
    );

    expect(code).toBeNull();
  });

  it("refuses a target as its own parent", async () => {
    const code = await codeFor(
      db
        .update(targets)
        .set({ parentId: world.alpha.targets.fridge.id })
        .where(sql`${targets.id} = ${world.alpha.targets.fridge.id}`),
    );

    expect(code).toBe(PG_ERROR.CHECK_VIOLATION);
  });

  it("refuses a parent target from another location", async () => {
    const code = await codeFor(
      db.insert(targets).values({
        locationId: world.alpha.locations.annex.id,
        kind: "equipment",
        name: "Annex shelf",
        parentId: world.alpha.targets.fridge.id,
      }),
    );

    expect(code).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("refuses to link a schedule to a target from another location in the same org", async () => {
    // Composite (target_id, location_id) and (check_schedule_id, location_id) FKs pin both to one location.
    const asTargetsLocation = await codeFor(
      db.insert(checkScheduleTargets).values({
        checkScheduleId: world.alpha.schedules.cleaning.id,
        targetId: world.alpha.targets.fridge.id,
        locationId: world.alpha.locations.annex.id,
      }),
    );
    expect(asTargetsLocation).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("refuses to link a schedule to a target from another organization", async () => {
    const code = await codeFor(
      db.insert(checkScheduleTargets).values({
        checkScheduleId: world.alpha.schedules.cleaning.id,
        targetId: world.beta.targets.fridge.id,
        locationId: world.alpha.locations.main.id,
      }),
    );

    expect(code).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("accepts a schedule's target from its own location", async () => {
    const code = await codeFor(
      db.insert(checkScheduleTargets).values({
        checkScheduleId: world.alpha.schedules.cleaning.id,
        targetId: world.alpha.targets.fridge.id,
        locationId: world.alpha.locations.main.id,
      }),
    );

    expect(code).toBeNull();
  });

  it("keeps one untargeted occurrence per schedule and slot", async () => {
    await seedOccurrence(db, world.alpha, {
      type: "cleaning",
      occurrenceDate: "2026-03-02",
    });

    const code = await codeFor(
      seedOccurrence(db, world.alpha, {
        type: "cleaning",
        occurrenceDate: "2026-03-02",
      }),
    );

    expect(code).toBe(PG_ERROR.UNIQUE_VIOLATION);
  });

  it("allows one occurrence per target in the same slot", async () => {
    await seedOccurrence(db, world.alpha, {
      type: "temperature",
      occurrenceDate: "2026-03-02",
    });
    const [second] = await db
      .insert(targets)
      .values({
        locationId: world.alpha.locations.main.id,
        kind: "equipment",
        name: "Fridge 2",
      })
      .returning();

    const code = await codeFor(
      db.insert(checkOccurrences).values({
        locationId: world.alpha.locations.main.id,
        checkScheduleId: world.alpha.schedules.temperature.id,
        occurrenceDate: "2026-03-02",
        scheduledTime: "08:00",
        availableAt: Temporal.Instant.from("2026-03-02T00:00:00Z"),
        title: world.alpha.schedules.temperature.title,
        checkVersionId: world.alpha.checks.fridgeCheck.versionId,
        targetId: second.id,
        targetName: second.name,
      }),
    );

    expect(code).toBeNull();
  });

  it("refuses a schedule that points at another location's check", async () => {
    const scheduleAt = (locationId: string) =>
      db.insert(checkSchedules).values({
        locationId,
        checkId: world.alpha.checks.fridgeCheck.id,
        weekdays: ["monday"],
        scheduledTimes: ["10:00"],
      });

    expect(await codeFor(scheduleAt(world.alpha.locations.main.id))).toBeNull();
    expect(await codeFor(scheduleAt(world.alpha.locations.annex.id))).toBe(
      PG_ERROR.FOREIGN_KEY_VIOLATION,
    );
  });

  it("refuses a record that points at another location's check version", async () => {
    const recordAt = (locationId: string) =>
      db.insert(checkRecords).values({
        locationId,
        title: "Cleaning",
        checkVersionId: world.alpha.checks.cleaning.versionId,
        entryDate: "2026-03-02",
        entryTime: "08:00",
        values: {},
        result: "pass",
        createdByUserId: world.alpha.admin.userId,
        recordedAt: currentInstant(),
        recordedByUserId: world.alpha.admin.userId,
      });

    expect(await codeFor(recordAt(world.alpha.locations.main.id))).toBeNull();
    expect(await codeFor(recordAt(world.alpha.locations.annex.id))).toBe(
      PG_ERROR.FOREIGN_KEY_VIOLATION,
    );
  });

  it("refuses an occurrence that points at another location's check version", async () => {
    const [annexSchedule] = await db
      .insert(checkSchedules)
      .values({
        locationId: world.alpha.locations.annex.id,
        checkId: world.alpha.annexChecks.cleaning.id,
        weekdays: ["monday"],
        scheduledTimes: ["10:00"],
      })
      .returning();

    const code = await codeFor(
      db.insert(checkOccurrences).values({
        locationId: world.alpha.locations.annex.id,
        checkScheduleId: annexSchedule.id,
        occurrenceDate: "2026-03-02",
        scheduledTime: "10:00",
        availableAt: Temporal.Instant.from("2026-03-02T00:00:00Z"),
        title: "Cleaning",
        checkVersionId: world.alpha.checks.cleaning.versionId,
      }),
    );

    expect(code).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("caps check and target names at the shared limits", async () => {
    const setCheckName = (name: string) =>
      db
        .update(checks)
        .set({ name })
        .where(sql`${checks.id} = ${world.alpha.checks.cleaning.id}`);
    const setTargetName = (name: string) =>
      db
        .update(targets)
        .set({ name })
        .where(sql`${targets.id} = ${world.alpha.targets.fridge.id}`);

    expect(
      await codeFor(setCheckName("a".repeat(CHECK_NAME_MAX_LENGTH))),
    ).toBeNull();
    expect(
      await codeFor(setCheckName("a".repeat(CHECK_NAME_MAX_LENGTH + 1))),
    ).toBe(PG_ERROR.CHECK_VIOLATION);
    expect(
      await codeFor(setTargetName("a".repeat(TARGET_NAME_MAX_LENGTH))),
    ).toBeNull();
    expect(
      await codeFor(setTargetName("a".repeat(TARGET_NAME_MAX_LENGTH + 1))),
    ).toBe(PG_ERROR.CHECK_VIOLATION);
    expect(await codeFor(setTargetName(""))).toBe(PG_ERROR.CHECK_VIOLATION);
  });

  it("refuses an unknown record result", async () => {
    const occurrenceId = await seedOccurrence(db, world.alpha, {
      type: "cleaning",
      occurrenceDate: "2026-03-02",
    });

    const code = await codeFor(
      db.insert(checkRecords).values({
        ...(await recordContextFor(db, occurrenceId)),
        values: {},
        result: "ok",
        createdByUserId: world.alpha.admin.userId,
        recordedAt: currentInstant(),
        recordedByUserId: world.alpha.admin.userId,
      }),
    );

    expect(code).toBe(PG_ERROR.CHECK_VIOLATION);
  });

  it("refuses a void without who voided it, or the other way round", async () => {
    const record = await seedRecord();
    const setVoid = (
      voidedAt: Temporal.Instant | null,
      voidedByUserId: string | null,
    ) =>
      db
        .update(checkRecords)
        .set({ voidedAt, voidedByUserId })
        .where(eq(checkRecords.id, record.id));

    expect(await codeFor(setVoid(currentInstant(), null))).toBe(
      PG_ERROR.CHECK_VIOLATION,
    );
    expect(await codeFor(setVoid(null, world.alpha.admin.userId))).toBe(
      PG_ERROR.CHECK_VIOLATION,
    );
    expect(
      await codeFor(setVoid(currentInstant(), world.alpha.admin.userId)),
    ).toBeNull();
  });

  it("refuses record and occurrence times that are not a zero-padded HH:MM", async () => {
    // Indexes sort these as text, which matches clock order only when zero-padded.
    const record = await seedRecord();
    const setEntryTime = (entryTime: string) =>
      db
        .update(checkRecords)
        .set({ entryTime })
        .where(eq(checkRecords.id, record.id));
    const setScheduledTime = (scheduledTime: string) =>
      db
        .update(checkOccurrences)
        .set({ scheduledTime })
        .where(eq(checkOccurrences.id, record.occurrenceId));

    expect(await codeFor(setEntryTime("23:59"))).toBeNull();
    expect(await codeFor(setScheduledTime("00:00"))).toBeNull();
    for (const time of ["8:00", "24:00", "12:60", "08:00:00", ""]) {
      expect(await codeFor(setEntryTime(time))).toBe(PG_ERROR.CHECK_VIOLATION);
      expect(await codeFor(setScheduledTime(time))).toBe(
        PG_ERROR.CHECK_VIOLATION,
      );
    }
  });

  it("refuses a schedule without days or times, or with unreadable ones", async () => {
    const setSchedule = (values: {
      weekdays?: string[];
      scheduledTimes?: string[];
    }) =>
      db
        .update(checkSchedules)
        .set(values)
        .where(eq(checkSchedules.id, world.alpha.schedules.cleaning.id));

    expect(
      await codeFor(
        setSchedule({
          weekdays: ["monday", "sunday"],
          scheduledTimes: ["08:00", "17:30"],
        }),
      ),
    ).toBeNull();
    expect(await codeFor(setSchedule({ weekdays: [] }))).toBe(
      PG_ERROR.CHECK_VIOLATION,
    );
    expect(await codeFor(setSchedule({ weekdays: ["mon"] }))).toBe(
      PG_ERROR.CHECK_VIOLATION,
    );
    expect(await codeFor(setSchedule({ scheduledTimes: [] }))).toBe(
      PG_ERROR.CHECK_VIOLATION,
    );
    expect(
      await codeFor(setSchedule({ scheduledTimes: ["08:00", "8:30"] })),
    ).toBe(PG_ERROR.CHECK_VIOLATION);
  });

  it("refuses an unknown membership role or status", async () => {
    const setMembership = (values: { role?: string; status?: string }) =>
      db
        .update(organizationMemberships)
        .set(values)
        .where(
          eq(organizationMemberships.id, world.alpha.employee.membershipId),
        );

    expect(
      await codeFor(setMembership({ role: ORG_ROLE.ADMIN, status: "invited" })),
    ).toBeNull();
    expect(await codeFor(setMembership({ role: "org:member" }))).toBe(
      PG_ERROR.CHECK_VIOLATION,
    );
    expect(await codeFor(setMembership({ status: "pending" }))).toBe(
      PG_ERROR.CHECK_VIOLATION,
    );
  });

  it("lets two users have no email", async () => {
    const mint = () =>
      db.insert(users).values({
        firstName: "Staff",
        lastName: `NoEmail-${crypto.randomUUID()}`,
        email: null,
      });

    expect(await codeFor(mint())).toBeNull();
    expect(await codeFor(mint())).toBeNull();
  });

  it("limits a membership position to 1..100 characters", async () => {
    const setPosition = (position: string | null) =>
      db
        .update(organizationMemberships)
        .set({ position })
        .where(
          eq(organizationMemberships.id, world.alpha.employee.membershipId),
        );

    expect(await codeFor(setPosition("Месар"))).toBeNull();
    expect(await codeFor(setPosition(null))).toBeNull();
    expect(await codeFor(setPosition(""))).toBe(PG_ERROR.CHECK_VIOLATION);
    expect(
      await codeFor(setPosition("x".repeat(EMPLOYEE_POSITION_MAX_LENGTH))),
    ).toBeNull();
    expect(
      await codeFor(setPosition("x".repeat(EMPLOYEE_POSITION_MAX_LENGTH + 1))),
    ).toBe(PG_ERROR.CHECK_VIOLATION);
  });

  it("refuses a reading filed under another location than its record", async () => {
    const record = await seedRecord();
    const insertReading = (locationId: string) =>
      db.insert(checkRecordReadings).values({
        checkRecordId: record.id,
        fieldId: FRIDGE_FIELD_ID,
        locationId,
        targetId: null,
        parameter: "temperature",
        value: "3",
        fails: false,
        recordedAt: currentInstant(),
      });

    expect(await codeFor(insertReading(world.alpha.locations.annex.id))).toBe(
      PG_ERROR.FOREIGN_KEY_VIOLATION,
    );
    expect(
      await codeFor(insertReading(world.alpha.locations.main.id)),
    ).toBeNull();
  });

  it("refuses a schedule that uses another organization's check", async () => {
    const code = await codeFor(
      db
        .update(checkSchedules)
        .set({ checkId: world.beta.checks.cleaning.id })
        .where(eq(checkSchedules.id, world.alpha.schedules.cleaning.id)),
    );

    expect(code).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("refuses an occurrence or record on another organization's check version", async () => {
    const record = await seedRecord();
    const foreignVersionId = world.beta.checks.cleaning.versionId;

    expect(
      await codeFor(
        db
          .update(checkOccurrences)
          .set({ checkVersionId: foreignVersionId })
          .where(eq(checkOccurrences.id, record.occurrenceId)),
      ),
    ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
    expect(
      await codeFor(
        db
          .update(checkRecords)
          .set({ checkVersionId: foreignVersionId })
          .where(eq(checkRecords.id, record.id)),
      ),
    ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("refuses to move a record, a schedule, a check or a version to another location than the rest of its check", async () => {
    const record = await seedRecord();
    const annexId = world.alpha.locations.annex.id;

    for (const move of [
      db
        .update(checkRecords)
        .set({ locationId: annexId })
        .where(eq(checkRecords.id, record.id)),
      db
        .update(checkSchedules)
        .set({ locationId: annexId })
        .where(eq(checkSchedules.id, world.alpha.schedules.temperature.id)),
      db
        .update(checks)
        .set({ locationId: annexId })
        .where(eq(checks.id, world.alpha.checks.fridgeCheck.id)),
      db
        .update(checkVersions)
        .set({ locationId: annexId })
        .where(eq(checkVersions.id, world.alpha.checks.fridgeCheck.versionId)),
    ]) {
      expect(await codeFor(move)).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
    }
  });

  it("lets only an area contain other items", async () => {
    const mainId = world.alpha.locations.main.id;
    const [kitchen] = await db
      .insert(targets)
      .values({ locationId: mainId, kind: "area", name: "Kitchen" })
      .returning();
    const [walls] = await db
      .insert(targets)
      .values({
        locationId: mainId,
        kind: "component",
        name: "Walls",
        parentId: kitchen.id,
      })
      .returning();
    const insertInside = (parentId: string, name: string) =>
      db
        .insert(targets)
        .values({ locationId: mainId, kind: "equipment", name, parentId });

    expect(
      await codeFor(insertInside(world.alpha.targets.fridge.id, "In fridge")),
    ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
    expect(await codeFor(insertInside(walls.id, "On walls"))).toBe(
      PG_ERROR.FOREIGN_KEY_VIOLATION,
    );
    expect(
      await codeFor(insertInside(kitchen.id, "Kitchen fridge")),
    ).toBeNull();
    expect(
      await codeFor(
        db
          .update(targets)
          .set({ kind: "equipment" })
          .where(eq(targets.id, kitchen.id)),
      ),
    ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("treats names that differ only by case as taken", async () => {
    const [check] = await db
      .select()
      .from(checks)
      .where(eq(checks.id, world.alpha.checks.cleaning.id));
    const mainId = world.alpha.locations.main.id;

    expect(
      await codeFor(
        db.insert(checks).values({
          locationId: mainId,
          name: check.name.toUpperCase(),
          category: check.category,
          appliesTo: check.appliesTo,
        }),
      ),
    ).toBe(PG_ERROR.UNIQUE_VIOLATION);
    expect(
      await codeFor(
        db.insert(locations).values({
          organizationId: world.alpha.organizationId,
          name: world.alpha.locations.main.name.toUpperCase(),
        }),
      ),
    ).toBe(PG_ERROR.UNIQUE_VIOLATION);

    await db
      .insert(targets)
      .values({ locationId: mainId, kind: "equipment", name: "Хладилник 2" });
    expect(
      await codeFor(
        db.insert(targets).values({
          locationId: mainId,
          kind: "equipment",
          name: "ХЛАДИЛНИК 2",
        }),
      ),
    ).toBe(PG_ERROR.UNIQUE_VIOLATION);
  });

  it("treats user email as globally unique, not per tenant", async () => {
    // lower(email) with no organization column: one person cannot be two user rows.
    const code = await codeFor(
      db.insert(users).values({
        clerkUserId: `user_conflict_${currentInstant().epochMilliseconds}`,
        firstName: "Same",
        lastName: "Address",
        email: world.alpha.employee.email.toUpperCase(),
      }),
    );

    expect(code).toBe(PG_ERROR.UNIQUE_VIOLATION);
  });

  it("no longer has the retired equipment and temperature tables", async () => {
    const tables = (
      await db.execute<{ tablename: string }>(
        sql`select tablename from pg_tables where schemaname = 'public'`,
      )
    ).map((row) => row.tablename);

    expect(tables).not.toContain("task_completions");
    expect(tables).not.toContain("temperature_logs");
    expect(tables).not.toContain("equipment");
    expect(tables).not.toContain("check_record_temperatures");
    expect(tables).toContain("targets");
    expect(tables).toContain("check_versions");
    expect(tables).toContain("check_record_readings");
    expect(tables).toContain("check_occurrences");
    expect(tables).toContain("check_records");
    expect(tables).toContain("check_schedules");
  });

  describe("reminders", () => {
    const insertReminder = (overrides: Partial<NewReminder> = {}) =>
      codeFor(
        db.insert(reminders).values({
          organizationId: world.alpha.organizationId,
          locationId: world.alpha.locations.main.id,
          checkId: world.alpha.checks.cleaning.id,
          offsetMinutes: -10,
          ...overrides,
        }),
      );

    it("accepts a reminder for a check at its own location", async () => {
      expect(await insertReminder()).toBeNull();
    });

    it("refuses a reminder naming another location than its check's", async () => {
      expect(
        await insertReminder({ locationId: world.alpha.locations.annex.id }),
      ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
    });

    it("refuses a reminder naming another organization", async () => {
      expect(
        await insertReminder({ organizationId: world.beta.organizationId }),
      ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
    });

    it("refuses the same offset twice on one check, but allows it on another check", async () => {
      expect(await insertReminder()).toBeNull();
      expect(await insertReminder()).toBe(PG_ERROR.UNIQUE_VIOLATION);
      expect(
        await insertReminder({ checkId: world.alpha.checks.fridgeCheck.id }),
      ).toBeNull();
    });

    it("refuses an offset more than a day away", async () => {
      expect(await insertReminder({ offsetMinutes: -1441 })).toBe(
        PG_ERROR.CHECK_VIOLATION,
      );
      expect(await insertReminder({ offsetMinutes: 1441 })).toBe(
        PG_ERROR.CHECK_VIOLATION,
      );
      expect(await insertReminder({ offsetMinutes: -1440 })).toBeNull();
      expect(await insertReminder({ offsetMinutes: 1440 })).toBeNull();
    });
  });

  describe("notification settings", () => {
    const settings = (userId = world.alpha.employee.userId) =>
      db.insert(notificationSettings).values({ userId });
    const hours = (
      values: Partial<typeof notificationWorkingHours.$inferInsert> = {},
    ) =>
      db.insert(notificationWorkingHours).values({
        userId: world.alpha.employee.userId,
        weekday: "monday",
        startsAt: "08:00",
        endsAt: "18:00",
        ...values,
      });

    it("defaults to on and not paused", async () => {
      const [row] = await settings().returning();

      expect(row.enabled).toBe(true);
      expect(row.pausedUntil).toBeNull();
    });

    it("accepts every weekday", async () => {
      await settings();

      for (const weekday of [
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
      ]) {
        expect(await codeFor(hours({ weekday }))).toBeNull();
      }
    });

    it("takes one range per weekday", async () => {
      await settings();
      await hours();

      expect(await codeFor(hours({ startsAt: "19:00", endsAt: "20:00" }))).toBe(
        PG_ERROR.UNIQUE_VIOLATION,
      );
    });

    it.each(["startsAt", "endsAt"])(
      "refuses a day without %s",
      async (time) => {
        await settings();

        expect(await codeFor(hours({ [time]: null }))).toBe(
          PG_ERROR.NOT_NULL_VIOLATION,
        );
      },
    );

    it.each([
      ["00:00", "00:00"],
      ["22:00", "00:00"],
      ["08:00", "08:30"],
    ])("accepts %s to %s", async (startsAt, endsAt) => {
      await settings();

      expect(await codeFor(hours({ startsAt, endsAt }))).toBeNull();
    });

    it.each([
      ["18:00", "08:00"],
      ["08:00", "08:00"],
      ["8:00", "18:00"],
      ["0:00", "18:00"],
      ["08:00", "24:00"],
    ])("refuses %s to %s", async (startsAt, endsAt) => {
      await settings();

      expect(await codeFor(hours({ startsAt, endsAt }))).toBe(
        PG_ERROR.CHECK_VIOLATION,
      );
    });

    it("refuses an unknown weekday", async () => {
      await settings();

      expect(await codeFor(hours({ weekday: "someday" }))).toBe(
        PG_ERROR.CHECK_VIOLATION,
      );
    });

    it("needs a settings row", async () => {
      expect(await codeFor(hours())).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
    });

    it("goes with the user", async () => {
      const [user] = await db
        .insert(users)
        .values({ firstName: "Gone", lastName: "Soon" })
        .returning();
      await settings(user.id);
      await hours({ userId: user.id });

      await db.delete(users).where(eq(users.id, user.id));

      expect(await db.select().from(notificationSettings)).toEqual([]);
      expect(await db.select().from(notificationWorkingHours)).toEqual([]);
    });
  });

  // Supabase exposes `public` through its Data API; the API itself connects as the owner.
  it("enables row-level security on every public table", async () => {
    const tables = await db.execute<{ tablename: string; rls: boolean }>(
      sql`select c.relname as tablename, c.relrowsecurity as rls
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind in ('r', 'p')`,
    );

    expect(tables.length).toBeGreaterThan(0);
    expect(
      tables.filter((table) => !table.rls).map((table) => table.tablename),
    ).toEqual([]);
  });
});
