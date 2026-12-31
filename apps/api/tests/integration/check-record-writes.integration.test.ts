import {
  addCalendarDays,
  checkRecordResponseSchema,
  startOfLocalDay,
  zonedDateString,
  currentInstant,
  type CheckRecordResponse,
} from "@haccp/shared";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  checkVersions,
  checkOccurrences,
  checkRecordDeviations,
  checkRecordReadings,
  checkRecords,
} from "../../src/core/db/schema/index.js";
import {
  CLEANING_FIELD_ID,
  FRIDGE_CHECK_DEFINITION,
  FRIDGE_FIELD_ID,
  seedOrganization,
  seedTwoTenants,
  type SeededOrg,
  type TwoTenantWorld,
} from "./harness/fixtures.js";
import {
  apiRequest,
  asAdmin,
  asEmployee,
  type Actor,
} from "./harness/request.js";

/**
 * HACCP-13: the check-records service owns first submission, edit/reactivation
 * and soft void (Undo) for the single current record attached to an occurrence.
 */
const CLEANED = { values: { [CLEANING_FIELD_ID]: true } };

function reading(value: number, correctiveNote?: string) {
  return {
    values: { [FRIDGE_FIELD_ID]: value },
    ...(correctiveNote === undefined ? {} : { correctiveNote }),
  };
}

describe("Check record writes", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "check-records" });
  });

  function today(): string {
    return zonedDateString(currentInstant(), org.timeZone);
  }

  async function insertOccurrence(overrides: {
    type: "temperature" | "cleaning";
    occurrenceDate?: string;
    locationId?: string;
    checkVersionId?: string;
    maxTempC?: number;
    availableAt?: Temporal.Instant;
    dueAt?: Temporal.Instant | null;
  }): Promise<string> {
    const locationId = overrides.locationId ?? org.locations.main.id;
    const checkScheduleId =
      overrides.type === "temperature"
        ? org.schedules.temperature.id
        : org.schedules.cleaning.id;
    const occurrenceDate = overrides.occurrenceDate ?? today();

    const [row] = await db
      .insert(checkOccurrences)
      .values({
        locationId,
        checkScheduleId,
        occurrenceDate,
        scheduledTime: "08:00",
        // Default: available from the start of the occurrence's calendar day, matching
        // the default 1440-minute completion window — a future-dated default occurrence
        // stays closed, a past-dated one is already open.
        availableAt:
          overrides.availableAt ??
          startOfLocalDay(occurrenceDate, org.timeZone),
        dueAt:
          overrides.dueAt === undefined
            ? Temporal.Instant.from(`${occurrenceDate}T08:00:00Z`)
            : overrides.dueAt,
        title: "Test occurrence",
        checkVersionId:
          overrides.checkVersionId ??
          (overrides.type === "temperature"
            ? org.checks.fridgeCheck.versionId
            : org.checks.cleaning.versionId),
        targetId:
          overrides.type === "temperature" ? org.targets.fridge.id : null,
        targetName: overrides.type === "temperature" ? "Fridge 1" : null,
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

  function recordWritePath(locationId: string, recordId: string): string {
    return `/locations/${locationId}/today/records/${recordId}`;
  }

  async function submit(
    occurrenceId: string,
    body: unknown,
  ): Promise<CheckRecordResponse> {
    const response = await apiRequest(
      recordPath(org.locations.main.id, occurrenceId),
      { method: "POST", actor: asEmployee(org), body: JSON.stringify(body) },
    );
    expect(response.status).toBe(201);
    return checkRecordResponseSchema.parse(await response.json());
  }

  async function edit(
    actor: Actor,
    recordId: string,
    body: unknown,
  ): Promise<Response> {
    return apiRequest(recordWritePath(org.locations.main.id, recordId), {
      method: "PUT",
      actor,
      body: JSON.stringify(body),
    });
  }

  async function stored(recordId: string) {
    const [record] = await db
      .select()
      .from(checkRecords)
      .where(eq(checkRecords.id, recordId));
    const readings = await db
      .select()
      .from(checkRecordReadings)
      .where(eq(checkRecordReadings.checkRecordId, recordId));
    const deviations = await db
      .select()
      .from(checkRecordDeviations)
      .where(eq(checkRecordDeviations.checkRecordId, recordId));
    return {
      record,
      readings: readings.map((row) => row.value),
      notes: deviations.map((row) => row.note),
    };
  }

  describe("POST — first submission", () => {
    it("submits a record for a check that cannot fail as not evaluated", async () => {
      const occurrenceId = await insertOccurrence({ type: "cleaning" });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(CLEANED),
        },
      );

      expect(response.status).toBe(201);
      const body = checkRecordResponseSchema.parse(await response.json());
      expect(body).toMatchObject({
        occurrenceId,
        active: true,
        recordedByUserId: org.employee.userId,
        createdByUserId: org.employee.userId,
        voidedAt: null,
        voidedByUserId: null,
        checkVersionId: org.checks.cleaning.versionId,
        result: "not_evaluated",
        values: { [CLEANING_FIELD_ID]: { type: "checkbox", value: true } },
        corrective: null,
      });
    });

    it("submits a passing reading and stores it as a typed reading", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(reading(3)),
        },
      );

      expect(response.status).toBe(201);
      const body = checkRecordResponseSchema.parse(await response.json());
      expect(body.result).toBe("pass");
      expect(body.values[FRIDGE_FIELD_ID]).toEqual({
        type: "measurement",
        value: 3,
        unit: "celsius",
        min: 0,
        max: 5,
        fails: false,
      });

      const readings = await db
        .select()
        .from(checkRecordReadings)
        .where(eq(checkRecordReadings.checkRecordId, body.id));
      expect(readings).toHaveLength(1);
      expect(readings[0]).toMatchObject({
        fieldId: FRIDGE_FIELD_ID,
        targetId: org.targets.fridge.id,
        locationId: org.locations.main.id,
        parameter: "temperature",
        value: "3.0000",
        minValue: "0.0000",
        maxValue: "5.0000",
        fails: false,
      });
    });

    it("rejects a failing reading with no corrective action", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(reading(12)),
        },
      );

      expect(response.status).toBe(400);

      const rows = await db
        .select()
        .from(checkRecords)
        .where(eq(checkRecords.occurrenceId, occurrenceId));
      expect(rows).toHaveLength(0);
    });

    it("accepts a failing reading with a corrective action", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(reading(12, "Moved stock to backup fridge")),
        },
      );

      expect(response.status).toBe(201);
      const body = checkRecordResponseSchema.parse(await response.json());
      expect(body.result).toBe("fail");
      expect(body.values[FRIDGE_FIELD_ID]).toMatchObject({
        value: 12,
        fails: true,
      });
      expect(body.corrective).toEqual({
        answers: [],
        note: "Moved stock to backup fridge",
      });
    });

    it("judges a reading against the occurrence's resolved limits, not the check's default", async () => {
      const occurrenceId = await insertOccurrence({
        type: "temperature",
        maxTempC: 2,
      });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(reading(3)),
        },
      );

      // 3 °C is inside the check's 0–5 default but outside this target's 0–2 override.
      expect(response.status).toBe(400);
    });

    it("validates against the occurrence's own check version after a newer one exists", async () => {
      const [newer] = await db
        .insert(checkVersions)
        .values({
          checkId: org.checks.fridgeCheck.id,
          locationId: org.locations.main.id,
          version: 2,
          definition: {
            ...FRIDGE_CHECK_DEFINITION,
            fields: [
              ...FRIDGE_CHECK_DEFINITION.fields,
              {
                id: "door_closed",
                type: "checkbox",
                label: "Door closed",
                required: true,
              },
            ],
          },
        })
        .returning();
      expect(newer).toBeDefined();
      const occurrenceId = await insertOccurrence({ type: "temperature" });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(reading(3)),
        },
      );

      expect(response.status).toBe(201);
      const body = checkRecordResponseSchema.parse(await response.json());
      expect(body.checkVersionId).toBe(org.checks.fridgeCheck.versionId);
    });

    it("rejects a reading outside the unit's range", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(reading(150)),
        },
      );

      expect(response.status).toBe(400);
    });

    it("rejects an answer for a field the occurrence's check does not have", async () => {
      const occurrenceId = await insertOccurrence({ type: "cleaning" });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(reading(3)),
        },
      );

      expect(response.status).toBe(400);
    });

    it("rejects a missing required answer", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify({ values: {} }),
        },
      );

      expect(response.status).toBe(400);
    });

    it("rejects an unticked required checkbox", async () => {
      const occurrenceId = await insertOccurrence({ type: "cleaning" });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify({ values: { [CLEANING_FIELD_ID]: false } }),
        },
      );

      expect(response.status).toBe(400);
    });

    it("409s a duplicate submission without overwriting the original", async () => {
      const occurrenceId = await insertOccurrence({ type: "cleaning" });

      const first = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(CLEANED),
        },
      );
      expect(first.status).toBe(201);
      const firstBody = checkRecordResponseSchema.parse(await first.json());

      const second = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asAdmin(org),
          body: JSON.stringify(CLEANED),
        },
      );
      expect(second.status).toBe(409);

      const rows = await db
        .select()
        .from(checkRecords)
        .where(eq(checkRecords.occurrenceId, occurrenceId));
      expect(rows).toHaveLength(1);
      expect(rows[0].id).toBe(firstBody.id);
      expect(rows[0].recordedByUserId).toBe(org.employee.userId);
    });

    it("rejects an occurrence dated after the organization's current local date", async () => {
      const occurrenceId = await insertOccurrence({
        type: "cleaning",
        occurrenceDate: addCalendarDays(today(), 1),
      });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(CLEANED),
        },
      );

      expect(response.status).toBe(400);
    });

    it("accepts an occurrence dated before the organization's current local date", async () => {
      const occurrenceId = await insertOccurrence({
        type: "cleaning",
        occurrenceDate: addCalendarDays(today(), -3),
      });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(CLEANED),
        },
      );

      expect(response.status).toBe(201);
    });

    it("rejects a write before availableAt", async () => {
      const occurrenceId = await insertOccurrence({
        type: "cleaning",
        // Far enough ahead that the DB round-trip itself can't close the gap.
        availableAt: currentInstant().add({ milliseconds: 60_000 }),
      });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(CLEANED),
        },
      );

      expect(response.status).toBe(400);
    });

    it("accepts a write at exactly availableAt", async () => {
      const occurrenceId = await insertOccurrence({
        type: "cleaning",
        availableAt: currentInstant(),
      });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(CLEANED),
        },
      );

      expect(response.status).toBe(201);
    });

    it("accepts a late submission past a finite deadline — the deadline never disables completion", async () => {
      const occurrenceId = await insertOccurrence({
        type: "cleaning",
        dueAt: currentInstant().subtract({ milliseconds: 60 * 60 * 1000 }),
      });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(CLEANED),
        },
      );

      expect(response.status).toBe(201);
    });

    it("accepts a no-deadline submission long after it opened", async () => {
      const occurrenceId = await insertOccurrence({
        type: "cleaning",
        occurrenceDate: addCalendarDays(today(), -30),
        availableAt: currentInstant().subtract({
          milliseconds: 30 * 24 * 60 * 60 * 1000,
        }),
        dueAt: null,
      });

      const response = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(CLEANED),
        },
      );

      expect(response.status).toBe(201);
    });
  });

  describe("PUT — edit and reactivate", () => {
    it("404s a record id that does not exist", async () => {
      const response = await apiRequest(
        recordWritePath(
          org.locations.main.id,
          "00000000-0000-4000-8000-000000000099",
        ),
        {
          method: "PUT",
          actor: asEmployee(org),
          body: JSON.stringify(CLEANED),
        },
      );

      expect(response.status).toBe(404);
    });

    it("replaces the answers, readings and attribution on an active record", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });
      const { id: recordId, recordedAt } = await submit(
        occurrenceId,
        reading(3),
      );

      const response = await edit(asAdmin(org), recordId, {
        ...reading(12, "Moved stock"),
        seenRecordedAt: recordedAt,
      });

      expect(response.status).toBe(200);
      const body = checkRecordResponseSchema.parse(await response.json());
      expect(body.id).toBe(recordId);
      expect(body.result).toBe("fail");
      expect(body.corrective).toEqual({ answers: [], note: "Moved stock" });
      expect(body.recordedByUserId).toBe(org.admin.userId);

      const readings = await db
        .select()
        .from(checkRecordReadings)
        .where(eq(checkRecordReadings.checkRecordId, body.id));
      expect(readings.map((row) => [row.value, row.fails])).toEqual([
        ["12.0000", true],
      ]);
    });

    it("reactivates a voided record and clears void attribution", async () => {
      const occurrenceId = await insertOccurrence({ type: "cleaning" });
      const { id: recordId } = await submit(occurrenceId, CLEANED);
      await apiRequest(recordWritePath(org.locations.main.id, recordId), {
        method: "DELETE",
        actor: asEmployee(org),
      });

      const response = await apiRequest(
        recordWritePath(org.locations.main.id, recordId),
        {
          method: "PUT",
          actor: asEmployee(org),
          body: JSON.stringify(CLEANED),
        },
      );

      expect(response.status).toBe(200);
      const body = checkRecordResponseSchema.parse(await response.json());
      expect(body.active).toBe(true);
      expect(body.voidedAt).toBeNull();
      expect(body.voidedByUserId).toBeNull();
    });

    it("reactivates a voided reading with new answers", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });
      const { id: recordId } = await submit(occurrenceId, reading(3));
      await apiRequest(recordWritePath(org.locations.main.id, recordId), {
        method: "DELETE",
        actor: asEmployee(org),
      });

      const response = await apiRequest(
        recordWritePath(org.locations.main.id, recordId),
        {
          method: "PUT",
          actor: asEmployee(org),
          body: JSON.stringify(reading(2)),
        },
      );

      expect(response.status).toBe(200);
      const body = checkRecordResponseSchema.parse(await response.json());
      expect(body.active).toBe(true);
      expect(body.voidedAt).toBeNull();
      expect(body.values[FRIDGE_FIELD_ID]).toMatchObject({ value: 2 });
    });
  });

  describe("a record the person hasn't seen", () => {
    it("corrects the record the person had seen", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });
      const first = await submit(occurrenceId, reading(3));

      const response = await edit(asAdmin(org), first.id, {
        ...reading(2),
        seenRecordedAt: first.recordedAt,
      });

      expect(response.status).toBe(200);
      expect((await stored(first.id)).readings).toEqual(["2.0000"]);
    });

    it("refuses a correction based on an older record, and changes nothing", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });
      const first = await submit(occurrenceId, reading(3));
      const second = await edit(asAdmin(org), first.id, {
        ...reading(12, "Moved stock"),
        seenRecordedAt: first.recordedAt,
      });
      expect(second.status).toBe(200);

      const late = await edit(asEmployee(org), first.id, {
        ...reading(2),
        seenRecordedAt: first.recordedAt,
      });

      expect(late.status).toBe(409);
      expect(await late.json()).toMatchObject({
        error: "CHECK_RECORD_ALREADY_EXISTS",
      });
      const after = await stored(first.id);
      expect(after.record.values[FRIDGE_FIELD_ID]).toMatchObject({ value: 12 });
      expect(after.record.recordedByUserId).toBe(org.admin.userId);
      expect(after.readings).toEqual(["12.0000"]);
      expect(after.notes).toEqual(["Moved stock"]);
    });

    it("treats a save that doesn't say what it saw as none seen", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });
      const first = await submit(occurrenceId, reading(3));

      const response = await edit(asEmployee(org), first.id, reading(2));

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: "CHECK_RECORD_ALREADY_EXISTS",
      });
      expect((await stored(first.id)).readings).toEqual(["3.0000"]);
    });

    it("refuses a time seen that is finer than the API writes", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });
      const first = await submit(occurrenceId, reading(3));

      // Ten decimals: one more than Temporal can read.
      const response = await edit(asEmployee(org), first.id, {
        ...reading(2),
        seenRecordedAt: first.recordedAt.replace("Z", "0000000Z"),
      });

      expect(response.status).toBe(400);
      expect((await stored(first.id)).readings).toEqual(["3.0000"]);
    });

    it("leaves one winner of two corrections at the same moment", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });
      const first = await submit(occurrenceId, reading(3));
      const seenRecordedAt = first.recordedAt;

      const responses = await Promise.all([
        edit(asAdmin(org), first.id, { ...reading(1), seenRecordedAt }),
        edit(asEmployee(org), first.id, { ...reading(2), seenRecordedAt }),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 409,
      ]);
      const winner = responses.findIndex((response) => response.status === 200);
      const after = await stored(first.id);
      expect(after.record.values[FRIDGE_FIELD_ID]).toMatchObject({
        value: winner + 1,
      });
      expect(after.readings).toEqual([`${winner + 1}.0000`]);
    });

    it("leaves one winner of two first records at the same moment", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });
      const record = (actor: Actor, value: number) =>
        apiRequest(recordPath(org.locations.main.id, occurrenceId), {
          method: "POST",
          actor,
          body: JSON.stringify(reading(value)),
        });

      const responses = await Promise.all([
        record(asAdmin(org), 1),
        record(asEmployee(org), 2),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([
        201, 409,
      ]);
      const loser = responses.find((response) => response.status === 409);
      expect(await loser?.json()).toMatchObject({
        error: "CHECK_RECORD_ALREADY_EXISTS",
      });
      const rows = await db
        .select()
        .from(checkRecords)
        .where(eq(checkRecords.occurrenceId, occurrenceId));
      expect(rows).toHaveLength(1);
    });

    it("records over an undone record, whatever was seen", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });
      const first = await submit(occurrenceId, reading(12, "Moved stock"));
      const undo = () =>
        apiRequest(recordWritePath(org.locations.main.id, first.id), {
          method: "DELETE",
          actor: asEmployee(org),
        });
      expect((await undo()).status).toBe(200);

      const again = await submit(occurrenceId, {
        ...reading(3),
        seenRecordedAt: null,
      });

      expect(again).toMatchObject({
        id: first.id,
        active: true,
        voidedAt: null,
        corrective: null,
      });
      const after = await stored(first.id);
      expect(after.readings).toEqual(["3.0000"]);
      expect(after.notes).toEqual([]);

      expect((await undo()).status).toBe(200);
      const edited = await edit(asAdmin(org), first.id, {
        ...reading(2),
        seenRecordedAt: "2000-01-01T00:00:00.000Z",
      });
      expect(edited.status).toBe(200);
    });
  });

  describe("DELETE — soft void / Undo", () => {
    it("retains the row, answers and readings, setting void attribution", async () => {
      const occurrenceId = await insertOccurrence({ type: "temperature" });
      const created = await apiRequest(
        recordPath(org.locations.main.id, occurrenceId),
        {
          method: "POST",
          actor: asEmployee(org),
          body: JSON.stringify(reading(3)),
        },
      );
      const createdBody = checkRecordResponseSchema.parse(await created.json());

      const response = await apiRequest(
        recordWritePath(org.locations.main.id, createdBody.id),
        { method: "DELETE", actor: asAdmin(org) },
      );

      expect(response.status).toBe(200);
      const body = checkRecordResponseSchema.parse(await response.json());
      expect(body.active).toBe(false);
      expect(body.voidedByUserId).toBe(org.admin.userId);
      expect(body.values).toEqual(createdBody.values);
      expect(body.result).toBe(createdBody.result);

      const [recordRow] = await db
        .select()
        .from(checkRecords)
        .where(eq(checkRecords.occurrenceId, occurrenceId));
      expect(recordRow).toBeDefined();
      const readings = await db
        .select()
        .from(checkRecordReadings)
        .where(eq(checkRecordReadings.checkRecordId, recordRow.id));
      expect(readings).toHaveLength(1);
    });

    it("accepts no reason payload", async () => {
      const occurrenceId = await insertOccurrence({ type: "cleaning" });
      const { id: recordId } = await submit(occurrenceId, CLEANED);

      const response = await apiRequest(
        recordWritePath(org.locations.main.id, recordId),
        { method: "DELETE", actor: asEmployee(org) },
      );

      expect(response.status).toBe(200);
    });

    it("404s a repeated void of an already-voided record", async () => {
      const occurrenceId = await insertOccurrence({ type: "cleaning" });
      const { id: recordId } = await submit(occurrenceId, CLEANED);
      await apiRequest(recordWritePath(org.locations.main.id, recordId), {
        method: "DELETE",
        actor: asEmployee(org),
      });

      const response = await apiRequest(
        recordWritePath(org.locations.main.id, recordId),
        { method: "DELETE", actor: asEmployee(org) },
      );

      expect(response.status).toBe(404);
    });

    it("404s a void addressed to another location", async () => {
      const occurrenceId = await insertOccurrence({ type: "cleaning" });
      const { id: recordId } = await submit(occurrenceId, CLEANED);

      const response = await apiRequest(
        recordWritePath(org.locations.annex.id, recordId),
        { method: "DELETE", actor: asAdmin(org) },
      );

      expect(response.status).toBe(404);
    });
  });

  describe("ownership boundary", () => {
    it("denies a forged occurrence/location mismatch within the same organization", async () => {
      const mainOccurrenceId = await insertOccurrence({
        type: "cleaning",
        locationId: org.locations.main.id,
      });

      const response = await apiRequest(
        recordPath(org.locations.annex.id, mainOccurrenceId),
        {
          method: "POST",
          actor: asAdmin(org),
          body: JSON.stringify(CLEANED),
        },
      );

      expect(response.status).toBe(404);
    });

    it("denies a cross-tenant occurrence id through the joined ownership chain", async () => {
      const world: TwoTenantWorld = await seedTwoTenants(db);
      const [alphaOccurrence] = await db
        .insert(checkOccurrences)
        .values({
          locationId: world.alpha.locations.main.id,
          checkScheduleId: world.alpha.schedules.cleaning.id,
          occurrenceDate: zonedDateString(
            currentInstant(),
            world.alpha.timeZone,
          ),
          scheduledTime: "08:00",
          availableAt: currentInstant().subtract({ milliseconds: 60_000 }),
          dueAt: currentInstant(),
          title: "Alpha occurrence",
          checkVersionId: world.alpha.checks.cleaning.versionId,
        })
        .returning({ id: checkOccurrences.id });

      const response = await apiRequest(
        recordPath(world.beta.locations.main.id, alphaOccurrence.id),
        {
          method: "POST",
          actor: asAdmin(world.beta),
          body: JSON.stringify(CLEANED),
        },
      );

      expect(response.status).toBe(404);
    });
  });
});
