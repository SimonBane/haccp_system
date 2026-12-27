import {
  addCalendarDays,
  getWeekdayFromDate,
  checkRecordResponseSchema,
  startOfLocalDay,
  todayResponseSchema,
  zonedDateString,
  zonedMinutesOfDay,
  type TodayResponse,
  currentInstant,
} from "@haccp/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { targets, checkOccurrences } from "../../src/core/db/schema/index.js";
import { addSchedule, deleteCheck } from "./harness/checks.js";
import {
  CLEANING_FIELD_ID,
  FRIDGE_FIELD_ID,
  seedOrganization,
  type SeededOrg,
} from "./harness/fixtures.js";
import { apiRequest, asAdmin, asEmployee } from "./harness/request.js";

/**
 * HACCP-15: Today's GET reads check_occurrences + the current check_record — check_schedules only to
 * drop a stopped schedule's undone rows, targets only to place a check in its room — and never materializes.
 */
describe("Today occurrences (GET)", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "today-occurrences" });
  });

  function today(): string {
    return zonedDateString(currentInstant(), org.timeZone);
  }

  /** HH:MM strictly before now today — same cutoff schedule create uses for same-day slots. */
  function pastTimeToday(): string {
    const minutes = Math.floor(
      zonedMinutesOfDay(currentInstant(), org.timeZone) / 2,
    );
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }

  function flatten(body: TodayResponse) {
    return [
      ...body.sections.morning,
      ...body.sections.afternoon,
      ...body.sections.evening,
    ];
  }

  async function insertOccurrence(overrides: {
    type: "temperature" | "cleaning";
    locationId?: string;
    scheduledTime?: string;
    occurrenceDate?: string;
    availableAt?: Temporal.Instant;
    dueAt?: Temporal.Instant | null;
    title?: string;
    targetId?: string;
    targetName?: string;
    maxTempC?: number;
  }): Promise<string> {
    const locationId = overrides.locationId ?? org.locations.main.id;
    const checkScheduleId =
      overrides.type === "temperature"
        ? org.schedules.temperature.id
        : org.schedules.cleaning.id;
    const occurrenceDate = overrides.occurrenceDate ?? today();
    const scheduledTime = overrides.scheduledTime ?? "08:00";

    const [row] = await db
      .insert(checkOccurrences)
      .values({
        locationId,
        checkScheduleId,
        occurrenceDate,
        scheduledTime,
        availableAt:
          overrides.availableAt ??
          startOfLocalDay(occurrenceDate, org.timeZone),
        dueAt:
          overrides.dueAt === undefined
            ? Temporal.Instant.from(`${occurrenceDate}T${scheduledTime}:00Z`)
            : overrides.dueAt,
        title: overrides.title ?? "Test occurrence",
        checkVersionId:
          overrides.type === "temperature"
            ? org.checks.fridgeCheck.versionId
            : org.checks.cleaning.versionId,
        targetId:
          overrides.targetId ??
          (overrides.type === "temperature" ? org.targets.fridge.id : null),
        targetName:
          overrides.type === "temperature" || overrides.targetId
            ? (overrides.targetName ?? "Fridge 1")
            : null,
        resolvedLimits:
          overrides.type === "temperature"
            ? { [FRIDGE_FIELD_ID]: { min: 0, max: overrides.maxTempC ?? 5 } }
            : {},
      })
      .returning({ id: checkOccurrences.id });

    return row.id;
  }

  function recordPath(locationId: string, occurrenceId: string): string {
    return `/locations/${locationId}/today/occurrences/${occurrenceId}/record`;
  }

  function todayGet(locationId: string, date: string) {
    return apiRequest(`/locations/${locationId}/today?date=${date}`, {
      actor: asEmployee(org),
    });
  }

  it("maps none/active/voided occurrences and scopes strictly by location", async () => {
    const noneId = await insertOccurrence({
      type: "cleaning",
      scheduledTime: "07:00",
    });
    const activeId = await insertOccurrence({
      type: "cleaning",
      scheduledTime: "08:00",
    });
    const voidedId = await insertOccurrence({
      type: "cleaning",
      scheduledTime: "09:00",
    });

    // An occurrence can only use a schedule and a check version of its own location.
    await db.insert(checkOccurrences).values({
      locationId: org.locations.annex.id,
      checkScheduleId: org.annexChecks.cleaning.checkScheduleId,
      occurrenceDate: today(),
      scheduledTime: "10:00",
      availableAt: startOfLocalDay(today(), org.timeZone),
      dueAt: Temporal.Instant.from(`${today()}T10:00:00Z`),
      title: "Annex occurrence",
      checkVersionId: org.annexChecks.cleaning.versionId,
    });

    const activeCreate = await apiRequest(
      recordPath(org.locations.main.id, activeId),
      {
        method: "POST",
        actor: asEmployee(org),
        body: JSON.stringify({ values: { [CLEANING_FIELD_ID]: true } }),
      },
    );
    expect(activeCreate.status).toBe(201);

    const voidedCreate = await apiRequest(
      recordPath(org.locations.main.id, voidedId),
      {
        method: "POST",
        actor: asEmployee(org),
        body: JSON.stringify({ values: { [CLEANING_FIELD_ID]: true } }),
      },
    );
    expect(voidedCreate.status).toBe(201);
    const voidedRecordId = checkRecordResponseSchema.parse(
      await voidedCreate.json(),
    ).id;
    const voidedUndo = await apiRequest(
      `/locations/${org.locations.main.id}/today/records/${voidedRecordId}`,
      {
        method: "DELETE",
        actor: asEmployee(org),
      },
    );
    expect(voidedUndo.status).toBe(200);

    const response = await todayGet(org.locations.main.id, today());
    expect(response.status).toBe(200);
    const body = todayResponseSchema.parse(await response.json());
    const items = flatten(body);

    expect(items.map((item) => item.occurrenceId).sort()).toEqual(
      [noneId, activeId, voidedId].sort(),
    );

    const noneItem = items.find((item) => item.occurrenceId === noneId)!;
    expect(noneItem.recordState).toBe("none");
    expect(noneItem.recordId).toBeNull();
    expect(noneItem.completedAt).toBeNull();

    const activeItem = items.find((item) => item.occurrenceId === activeId)!;
    expect(activeItem.recordState).toBe("active");
    expect(activeItem.status).toBe("completed");
    expect(activeItem.completedAt).not.toBeNull();

    const voidedItem = items.find((item) => item.occurrenceId === voidedId)!;
    expect(voidedItem.recordState).toBe("voided");
    expect(voidedItem.recordId).toBe(voidedRecordId);
    expect(voidedItem.completedAt).toBeNull();
    expect(voidedItem.completedBy).toBeNull();
  });

  it("reports the occurrence's own stored title, target and limits, with its check version", async () => {
    // Deliberately stale relative to the seeded schedule/target — proves GET never joins them.
    const occurrenceId = await insertOccurrence({
      type: "temperature",
      title: "Historical fridge check (old wording)",
      targetName: "Old fridge label",
      maxTempC: 3,
    });

    const response = await todayGet(org.locations.main.id, today());
    const body = todayResponseSchema.parse(await response.json());
    const items = flatten(body);
    const item = items.find((entry) => entry.occurrenceId === occurrenceId)!;

    expect(item.title).toBe("Historical fridge check (old wording)");
    expect(item.targetName).toBe("Old fridge label");
    expect(item.resolvedLimits).toEqual({
      [FRIDGE_FIELD_ID]: { min: 0, max: 3 },
    });
    expect(body.checkVersions[item.checkVersionId]).toMatchObject({
      checkId: org.checks.fridgeCheck.id,
      checkName: "Fridge check",
      category: "temperature",
      version: 1,
    });
  });

  // Records reads the same version summary, so a field added for a printout reaches every tablet.
  it("sends no check version field beyond these", async () => {
    await insertOccurrence({ type: "temperature" });

    const response = await todayGet(org.locations.main.id, today());
    const { checkVersions } = (await response.json()) as TodayResponse;

    const [version] = Object.values(checkVersions);
    expect(Object.keys(version).sort()).toEqual([
      "appliesTo",
      "category",
      "checkId",
      "checkName",
      "definition",
      "id",
      "onDemand",
      "publishedAt",
      "version",
    ]);
  });

  it("places each check in its room: the area itself, or the area holding the item", async () => {
    const [kitchen] = await db
      .insert(targets)
      .values({
        locationId: org.locations.main.id,
        kind: "area",
        name: "Kitchen 2",
      })
      .returning();
    const [walls, slicer] = await db
      .insert(targets)
      .values([
        {
          locationId: org.locations.main.id,
          kind: "component",
          name: "Walls",
          parentId: kitchen.id,
        },
        {
          locationId: org.locations.main.id,
          kind: "equipment",
          name: "Slicer",
          parentId: kitchen.id,
        },
      ])
      .returning();
    const ids = {
      kitchen: await insertOccurrence({
        type: "cleaning",
        targetId: kitchen.id,
        targetName: "Kitchen 2",
      }),
      walls: await insertOccurrence({
        type: "cleaning",
        targetId: walls.id,
        targetName: "Walls",
      }),
      slicer: await insertOccurrence({
        type: "cleaning",
        targetId: slicer.id,
        targetName: "Slicer",
      }),
      fridge: await insertOccurrence({ type: "temperature" }),
      untargeted: await insertOccurrence({ type: "cleaning" }),
    };

    const response = await todayGet(org.locations.main.id, today());
    const items = flatten(todayResponseSchema.parse(await response.json()));
    const byId = (id: string) =>
      items.find((entry) => entry.occurrenceId === id)!;
    const room = { id: kitchen.id, name: "Kitchen 2" };

    expect(byId(ids.kitchen)).toMatchObject({ targetKind: "area", area: room });
    expect(byId(ids.walls)).toMatchObject({
      targetName: "Walls",
      targetKind: "component",
      area: room,
    });
    expect(byId(ids.slicer)).toMatchObject({
      targetKind: "equipment",
      area: room,
    });
    expect(byId(ids.fridge)).toMatchObject({
      targetKind: "equipment",
      area: null,
    });
    expect(byId(ids.untargeted)).toMatchObject({
      targetKind: null,
      area: null,
    });
  });

  it("returns an active record's answers and result, and hides a voided one's", async () => {
    const passedId = await insertOccurrence({
      type: "temperature",
      scheduledTime: "07:00",
    });
    const voidedId = await insertOccurrence({
      type: "cleaning",
      scheduledTime: "09:00",
    });

    await apiRequest(recordPath(org.locations.main.id, passedId), {
      method: "POST",
      actor: asEmployee(org),
      body: JSON.stringify({ values: { [FRIDGE_FIELD_ID]: 3.5 } }),
    });
    const voidedRecord = checkRecordResponseSchema.parse(
      await (
        await apiRequest(recordPath(org.locations.main.id, voidedId), {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify({ values: { [CLEANING_FIELD_ID]: true } }),
        })
      ).json(),
    );
    await apiRequest(
      `/locations/${org.locations.main.id}/today/records/${voidedRecord.id}`,
      { method: "DELETE", actor: asEmployee(org) },
    );

    const items = flatten(
      todayResponseSchema.parse(
        await (await todayGet(org.locations.main.id, today())).json(),
      ),
    );

    const passed = items.find((item) => item.occurrenceId === passedId)!;
    expect(passed.result).toBe("pass");
    expect(passed.values?.[FRIDGE_FIELD_ID]).toMatchObject({ value: 3.5 });

    const voided = items.find((item) => item.occurrenceId === voidedId)!;
    expect(voided.result).toBeNull();
    expect(voided.values).toBeNull();
  });

  describe("after its check is deleted", () => {
    const opened = () => currentInstant().subtract({ milliseconds: 60_000 });

    async function record(occurrenceId: string) {
      return apiRequest(recordPath(org.locations.main.id, occurrenceId), {
        method: "POST",
        actor: asEmployee(org),
        body: JSON.stringify({ values: { [CLEANING_FIELD_ID]: true } }),
      });
    }

    async function deleteCleaning() {
      const response = await deleteCheck(
        asAdmin(org),
        org.locations.main.id,
        org.checks.cleaning.id,
      );
      expect(response.status).toBe(204);
    }

    it("drops its open and undone rows from Today but keeps its completed ones", async () => {
      const openId = await insertOccurrence({
        type: "cleaning",
        scheduledTime: "07:00",
        availableAt: opened(),
      });
      const doneId = await insertOccurrence({
        type: "cleaning",
        scheduledTime: "07:30",
        availableAt: opened(),
      });
      const undoneId = await insertOccurrence({
        type: "cleaning",
        scheduledTime: "07:45",
        availableAt: opened(),
      });
      expect((await record(doneId)).status).toBe(201);
      const undone = checkRecordResponseSchema.parse(
        await (await record(undoneId)).json(),
      );
      const undo = await apiRequest(
        `/locations/${org.locations.main.id}/today/records/${undone.id}`,
        { method: "DELETE", actor: asEmployee(org) },
      );
      expect(undo.status).toBe(200);

      await deleteCleaning();

      const response = await todayGet(org.locations.main.id, today());
      const ids = flatten(todayResponseSchema.parse(await response.json())).map(
        (item) => item.occurrenceId,
      );
      expect(ids).toContain(doneId);
      expect(ids).not.toContain(openId);
      expect(ids).not.toContain(undoneId);
    });

    it("refuses a new record on a row that was already open", async () => {
      const openId = await insertOccurrence({
        type: "cleaning",
        availableAt: opened(),
      });

      await deleteCleaning();

      expect((await record(openId)).status).toBe(404);
    });
  });

  it("shows a schedule creation's reconciled occurrence on an immediate refetch", async () => {
    const weekday = getWeekdayFromDate(today());

    const created = await addSchedule(
      asAdmin(org),
      org.locations.main.id,
      org.checks.cleaning.id,
      { weekdays: [weekday], scheduledTimes: ["23:59"] },
    );

    const getResponse = await todayGet(org.locations.main.id, today());
    const body = todayResponseSchema.parse(await getResponse.json());
    const evening = body.sections.evening;

    expect(evening.some((item) => item.checkScheduleId === created.id)).toBe(
      true,
    );
  });

  it("does not show a newly created schedule whose due time is already past", async () => {
    const weekday = getWeekdayFromDate(today());
    const title = "Should not appear on Today";

    const created = await addSchedule(
      asAdmin(org),
      org.locations.main.id,
      org.checks.cleaning.id,
      { weekdays: [weekday], scheduledTimes: [pastTimeToday()] },
    );

    const response = await todayGet(org.locations.main.id, today());
    expect(response.status).toBe(200);
    const items = flatten(todayResponseSchema.parse(await response.json()));

    expect(items.some((item) => item.checkScheduleId === created.id)).toBe(
      false,
    );
    expect(items.some((item) => item.title === title)).toBe(false);
  });

  it("returns a future date's stored occurrences without denying the read", async () => {
    const tomorrow = addCalendarDays(today(), 1);
    const occurrenceId = await insertOccurrence({
      type: "cleaning",
      occurrenceDate: tomorrow,
      scheduledTime: "08:00",
      dueAt: Temporal.Instant.from(`${tomorrow}T08:00:00Z`),
    });

    const response = await todayGet(org.locations.main.id, tomorrow);
    expect(response.status).toBe(200);
    const body = todayResponseSchema.parse(await response.json());
    expect(body.date).toBe(tomorrow);
    expect(
      flatten(body).some((item) => item.occurrenceId === occurrenceId),
    ).toBe(true);
  });

  it("returns never-opened past work as overdue", async () => {
    const yesterday = addCalendarDays(today(), -1);
    const occurrenceId = await insertOccurrence({
      type: "cleaning",
      occurrenceDate: yesterday,
      scheduledTime: "08:00",
      dueAt: Temporal.Instant.from(`${yesterday}T08:00:00Z`),
    });

    const response = await todayGet(org.locations.main.id, yesterday);
    expect(response.status).toBe(200);
    const item = flatten(todayResponseSchema.parse(await response.json())).find(
      (entry) => entry.occurrenceId === occurrenceId,
    );

    expect(item).toBeDefined();
    expect(item!.recordState).toBe("none");
    expect(item!.status).toBe("overdue");
    expect(item!.completedAt).toBeNull();
  });

  it("returns upcoming for an occurrence before its own availableAt", async () => {
    const occurrenceId = await insertOccurrence({
      type: "cleaning",
      availableAt: currentInstant().add({ milliseconds: 60 * 60 * 1000 }),
    });

    const response = await todayGet(org.locations.main.id, today());
    expect(response.status).toBe(200);
    const item = flatten(todayResponseSchema.parse(await response.json())).find(
      (entry) => entry.occurrenceId === occurrenceId,
    );

    expect(item).toBeDefined();
    expect(item!.status).toBe("upcoming");
  });

  it("never reports overdue for a no-deadline occurrence, however late", async () => {
    const yesterday = addCalendarDays(today(), -1);
    const occurrenceId = await insertOccurrence({
      type: "cleaning",
      occurrenceDate: yesterday,
      availableAt: startOfLocalDay(yesterday, org.timeZone),
      dueAt: null,
    });

    const response = await todayGet(org.locations.main.id, yesterday);
    expect(response.status).toBe(200);
    const item = flatten(todayResponseSchema.parse(await response.json())).find(
      (entry) => entry.occurrenceId === occurrenceId,
    );

    expect(item).toBeDefined();
    expect(item!.status).toBe("pending");
    expect(item!.dueAt).toBeNull();
  });

  it("never materializes work as a side effect of a read", async () => {
    const before = await db.select().from(checkOccurrences);

    const response = await todayGet(org.locations.main.id, today());
    expect(response.status).toBe(200);

    const after = await db.select().from(checkOccurrences);
    expect(after.length).toBe(before.length);
  });
});
