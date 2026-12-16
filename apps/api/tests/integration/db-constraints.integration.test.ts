import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  formVersions,
  forms,
  locations,
  organizationMemberLocations,
  organizationMemberships,
  targets,
  taskOccurrences,
  taskRecordReadings,
  taskRecords,
  taskTemplates,
  taskTemplateTargets,
  users,
} from "../../src/core/db/schema/index.js";
import {
  EMPLOYEE_POSITION_MAX_LENGTH,
  FORM_NAME_MAX_LENGTH,
  ORG_ROLE,
  TARGET_NAME_MAX_LENGTH,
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
      .insert(taskRecords)
      .values({
        ...(await recordContextFor(db, occurrenceId)),
        values: {},
        result: "pass",
        createdByUserId: world.alpha.admin.userId,
        recordedAt: new Date(),
        recordedByUserId: world.alpha.admin.userId,
      })
      .returning({ id: taskRecords.id });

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
      .set({ archivedAt: new Date() })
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

  it("refuses to link a template to a target from another location in the same org", async () => {
    // Composite (target_id, location_id) and (task_template_id, location_id) FKs pin both to one location.
    const asTargetsLocation = await codeFor(
      db.insert(taskTemplateTargets).values({
        taskTemplateId: world.alpha.templates.cleaning.id,
        targetId: world.alpha.targets.fridge.id,
        locationId: world.alpha.locations.annex.id,
      }),
    );
    expect(asTargetsLocation).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("refuses to link a template to a target from another organization", async () => {
    const code = await codeFor(
      db.insert(taskTemplateTargets).values({
        taskTemplateId: world.alpha.templates.cleaning.id,
        targetId: world.beta.targets.fridge.id,
        locationId: world.alpha.locations.main.id,
      }),
    );

    expect(code).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("accepts a template's target from its own location", async () => {
    const code = await codeFor(
      db.insert(taskTemplateTargets).values({
        taskTemplateId: world.alpha.templates.cleaning.id,
        targetId: world.alpha.targets.fridge.id,
        locationId: world.alpha.locations.main.id,
      }),
    );

    expect(code).toBeNull();
  });

  it("keeps one untargeted occurrence per template and slot", async () => {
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
      db.insert(taskOccurrences).values({
        locationId: world.alpha.locations.main.id,
        organizationId: world.alpha.organizationId,
        taskTemplateId: world.alpha.templates.temperature.id,
        occurrenceDate: "2026-03-02",
        scheduledTime: "08:00",
        availableAt: new Date("2026-03-02T00:00:00Z"),
        title: world.alpha.templates.temperature.title,
        formVersionId: world.alpha.forms.fridgeCheck.versionId,
        targetId: second.id,
        targetName: second.name,
      }),
    );

    expect(code).toBeNull();
  });

  it("refuses a schedule that points at another location's check", async () => {
    const scheduleAt = (locationId: string) =>
      db.insert(taskTemplates).values({
        locationId,
        organizationId: world.alpha.organizationId,
        formId: world.alpha.forms.fridgeCheck.id,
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
      db.insert(taskRecords).values({
        locationId,
        organizationId: world.alpha.organizationId,
        title: "Cleaning",
        formVersionId: world.alpha.forms.cleaning.versionId,
        entryDate: "2026-03-02",
        entryTime: "08:00",
        values: {},
        result: "pass",
        createdByUserId: world.alpha.admin.userId,
        recordedAt: new Date(),
        recordedByUserId: world.alpha.admin.userId,
      });

    expect(await codeFor(recordAt(world.alpha.locations.main.id))).toBeNull();
    expect(await codeFor(recordAt(world.alpha.locations.annex.id))).toBe(
      PG_ERROR.FOREIGN_KEY_VIOLATION,
    );
  });

  it("refuses an occurrence that points at another location's check version", async () => {
    const [annexSchedule] = await db
      .insert(taskTemplates)
      .values({
        locationId: world.alpha.locations.annex.id,
        organizationId: world.alpha.organizationId,
        formId: world.alpha.annexForms.cleaning.id,
        weekdays: ["monday"],
        scheduledTimes: ["10:00"],
      })
      .returning();

    const code = await codeFor(
      db.insert(taskOccurrences).values({
        locationId: world.alpha.locations.annex.id,
        organizationId: world.alpha.organizationId,
        taskTemplateId: annexSchedule.id,
        occurrenceDate: "2026-03-02",
        scheduledTime: "10:00",
        availableAt: new Date("2026-03-02T00:00:00Z"),
        title: "Cleaning",
        formVersionId: world.alpha.forms.cleaning.versionId,
      }),
    );

    expect(code).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("caps form and target names at the shared limits", async () => {
    const setFormName = (name: string) =>
      db
        .update(forms)
        .set({ name })
        .where(sql`${forms.id} = ${world.alpha.forms.cleaning.id}`);
    const setTargetName = (name: string) =>
      db
        .update(targets)
        .set({ name })
        .where(sql`${targets.id} = ${world.alpha.targets.fridge.id}`);

    expect(
      await codeFor(setFormName("a".repeat(FORM_NAME_MAX_LENGTH))),
    ).toBeNull();
    expect(
      await codeFor(setFormName("a".repeat(FORM_NAME_MAX_LENGTH + 1))),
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
      db.insert(taskRecords).values({
        ...(await recordContextFor(db, occurrenceId)),
        values: {},
        result: "ok",
        createdByUserId: world.alpha.admin.userId,
        recordedAt: new Date(),
        recordedByUserId: world.alpha.admin.userId,
      }),
    );

    expect(code).toBe(PG_ERROR.CHECK_VIOLATION);
  });

  it("refuses a void without who voided it, or the other way round", async () => {
    const record = await seedRecord();
    const setVoid = (voidedAt: Date | null, voidedByUserId: string | null) =>
      db
        .update(taskRecords)
        .set({ voidedAt, voidedByUserId })
        .where(eq(taskRecords.id, record.id));

    expect(await codeFor(setVoid(new Date(), null))).toBe(
      PG_ERROR.CHECK_VIOLATION,
    );
    expect(await codeFor(setVoid(null, world.alpha.admin.userId))).toBe(
      PG_ERROR.CHECK_VIOLATION,
    );
    expect(
      await codeFor(setVoid(new Date(), world.alpha.admin.userId)),
    ).toBeNull();
  });

  it("refuses record and occurrence times that are not a zero-padded HH:MM", async () => {
    // Indexes sort these as text, which matches clock order only when zero-padded.
    const record = await seedRecord();
    const setEntryTime = (entryTime: string) =>
      db
        .update(taskRecords)
        .set({ entryTime })
        .where(eq(taskRecords.id, record.id));
    const setScheduledTime = (scheduledTime: string) =>
      db
        .update(taskOccurrences)
        .set({ scheduledTime })
        .where(eq(taskOccurrences.id, record.occurrenceId));

    expect(await codeFor(setEntryTime("23:59"))).toBeNull();
    expect(await codeFor(setScheduledTime("00:00"))).toBeNull();
    for (const time of ["8:00", "24:00", "12:60", "08:00:00", ""]) {
      expect(await codeFor(setEntryTime(time))).toBe(PG_ERROR.CHECK_VIOLATION);
      expect(await codeFor(setScheduledTime(time))).toBe(
        PG_ERROR.CHECK_VIOLATION,
      );
    }
  });

  it("refuses a template schedule without days or times, or with unreadable ones", async () => {
    const setSchedule = (values: {
      weekdays?: string[];
      scheduledTimes?: string[];
    }) =>
      db
        .update(taskTemplates)
        .set(values)
        .where(eq(taskTemplates.id, world.alpha.templates.cleaning.id));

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
      db.insert(taskRecordReadings).values({
        taskRecordId: record.id,
        fieldId: FRIDGE_FIELD_ID,
        locationId,
        targetId: null,
        parameter: "temperature",
        value: "3",
        fails: false,
        recordedAt: new Date(),
      });

    expect(await codeFor(insertReading(world.alpha.locations.annex.id))).toBe(
      PG_ERROR.FOREIGN_KEY_VIOLATION,
    );
    expect(
      await codeFor(insertReading(world.alpha.locations.main.id)),
    ).toBeNull();
  });

  it("refuses a template that uses another organization's form", async () => {
    const code = await codeFor(
      db
        .update(taskTemplates)
        .set({ formId: world.beta.forms.cleaning.id })
        .where(eq(taskTemplates.id, world.alpha.templates.cleaning.id)),
    );

    expect(code).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("refuses an occurrence or record on another organization's form version", async () => {
    const record = await seedRecord();
    const foreignVersionId = world.beta.forms.cleaning.versionId;

    expect(
      await codeFor(
        db
          .update(taskOccurrences)
          .set({ formVersionId: foreignVersionId })
          .where(eq(taskOccurrences.id, record.occurrenceId)),
      ),
    ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
    expect(
      await codeFor(
        db
          .update(taskRecords)
          .set({ formVersionId: foreignVersionId })
          .where(eq(taskRecords.id, record.id)),
      ),
    ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });

  it("refuses rows filed under another organization than their location or form", async () => {
    const record = await seedRecord();
    const betaId = world.beta.organizationId;

    expect(
      await codeFor(
        db
          .update(taskRecords)
          .set({ organizationId: betaId })
          .where(eq(taskRecords.id, record.id)),
      ),
    ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
    expect(
      await codeFor(
        db
          .update(taskTemplates)
          .set({ organizationId: betaId })
          .where(eq(taskTemplates.id, world.alpha.templates.temperature.id)),
      ),
    ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
    expect(
      await codeFor(
        db
          .update(forms)
          .set({ organizationId: betaId })
          .where(eq(forms.id, world.alpha.forms.fridgeCheck.id)),
      ),
    ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
    expect(
      await codeFor(
        db
          .update(formVersions)
          .set({ locationId: world.alpha.locations.annex.id })
          .where(eq(formVersions.id, world.alpha.forms.fridgeCheck.versionId)),
      ),
    ).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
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
    const [form] = await db
      .select()
      .from(forms)
      .where(eq(forms.id, world.alpha.forms.cleaning.id));
    const mainId = world.alpha.locations.main.id;

    expect(
      await codeFor(
        db.insert(forms).values({
          locationId: mainId,
          organizationId: world.alpha.organizationId,
          name: form.name.toUpperCase(),
          category: form.category,
          appliesTo: form.appliesTo,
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
        clerkUserId: `user_conflict_${Date.now()}`,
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
    expect(tables).not.toContain("task_record_temperatures");
    expect(tables).toContain("targets");
    expect(tables).toContain("form_versions");
    expect(tables).toContain("task_record_readings");
    expect(tables).toContain("task_occurrences");
    expect(tables).toContain("task_records");
    expect(tables).toContain("task_templates");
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
