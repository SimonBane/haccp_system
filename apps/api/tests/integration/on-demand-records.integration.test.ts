import {
  API_ERROR_CODE,
  addCalendarDays,
  checkResponseSchema,
  recordsListResponseSchema,
  checkRecordResponseSchema,
  todayResponseSchema,
  zonedDateString,
  zonedTimeString,
  currentInstant,
} from "@haccp/shared";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  checkRecordReadings,
  checkRecords,
} from "../../src/core/db/schema/index.js";
import { deleteCheck, saveCheck } from "./harness/checks.js";
import { PG_ERROR, postgresErrorCode } from "./harness/db.js";
import {
  CLEANING_FIELD_ID,
  FRIDGE_FIELD_ID,
  recordContextFor,
  seedOccurrence,
  seedOrganization,
  type SeededOrg,
} from "./harness/fixtures.js";
import { apiRequest, asAdmin, asEmployee } from "./harness/request.js";

describe("on-demand records", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "on-demand" });
  });

  /** Now, not earlier: just after midnight an earlier entry would belong to yesterday. */
  function currentEntryTime(): { entryDate: string; entryTime: string } {
    const instant = currentInstant();
    return {
      entryDate: zonedDateString(instant, org.timeZone),
      entryTime: zonedTimeString(instant, org.timeZone),
    };
  }

  function today(): string {
    return zonedDateString(currentInstant(), org.timeZone);
  }

  async function setOnDemand(
    checkId: string,
    onDemand: boolean | undefined,
    owner: SeededOrg = org,
  ) {
    const response = await saveCheck(
      asAdmin(owner),
      owner.locations.main.id,
      checkId,
      onDemand === undefined
        ? {}
        : { onDemand, ...(onDemand ? { schedules: [] } : {}) },
    );
    expect(response.status).toBe(200);
    return checkResponseSchema.parse(await response.json()).check;
  }

  function logEntry(
    checkId: string,
    body: Record<string, unknown> = {},
    options: { locationId?: string; actor?: ReturnType<typeof asAdmin> } = {},
  ) {
    const locationId = options.locationId ?? org.locations.main.id;
    return apiRequest(
      `/locations/${locationId}/today/checks/${checkId}/records`,
      {
        method: "POST",
        actor: options.actor ?? asEmployee(org),
        body: JSON.stringify({
          checkVersionId: org.checks.fridgeCheck.versionId,
          targetId: org.targets.fridge.id,
          values: { [FRIDGE_FIELD_ID]: 2 },
          ...currentEntryTime(),
          ...body,
        }),
      },
    );
  }

  async function getToday() {
    const response = await apiRequest(
      `/locations/${org.locations.main.id}/today?date=${today()}`,
      { actor: asEmployee(org) },
    );
    expect(response.status).toBe(200);
    return todayResponseSchema.parse(await response.json());
  }

  async function getRecords(query: Record<string, string> = {}) {
    const params = new URLSearchParams({
      dateFrom: addCalendarDays(today(), -2),
      dateTo: today(),
      ...query,
    });
    const response = await apiRequest(
      `/locations/${org.locations.main.id}/records?${params.toString()}`,
      { actor: asAdmin(org) },
    );
    expect(response.status).toBe(200);
    return recordsListResponseSchema.parse(await response.json());
  }

  describe("the check setting", () => {
    it("is off for a new check and can be turned on and off", async () => {
      expect(
        (await setOnDemand(org.checks.fridgeCheck.id, undefined)).onDemand,
      ).toBe(false);
      expect(
        (await setOnDemand(org.checks.fridgeCheck.id, true)).onDemand,
      ).toBe(true);
      // An update that leaves it out keeps it.
      expect(
        (await setOnDemand(org.checks.fridgeCheck.id, undefined)).onDemand,
      ).toBe(true);
      expect(
        (await setOnDemand(org.checks.fridgeCheck.id, false)).onDemand,
      ).toBe(false);
    });
  });

  describe("Today", () => {
    it("offers only flagged checks, with their own limits, and the location's items", async () => {
      await setOnDemand(org.checks.fridgeCheck.id, true);

      const body = await getToday();

      expect(body.onDemand.checks).toEqual([
        {
          checkId: org.checks.fridgeCheck.id,
          name: expect.any(String),
          checkVersionId: org.checks.fridgeCheck.versionId,
          appliesTo: "per_item",
          resolvedLimits: { [FRIDGE_FIELD_ID]: { min: 0, max: 5 } },
        },
      ]);
      expect(body.onDemand.items).toEqual([
        {
          targetId: org.targets.fridge.id,
          targetName: org.targets.fridge.name,
          limits: {},
        },
      ]);
      expect(
        body.checkVersions[org.checks.fridgeCheck.versionId],
      ).toBeDefined();
    });

    it("drops an archived check", async () => {
      await setOnDemand(org.checks.cleaning.id, true);
      const archived = await deleteCheck(
        asAdmin(org),
        org.locations.main.id,
        org.checks.cleaning.id,
      );
      expect(archived.status).toBe(204);

      expect((await getToday()).onDemand.checks).toEqual([]);
    });
  });

  describe("logging an entry", () => {
    it("stores a record with no schedule or occurrence, judged by the check's limits", async () => {
      await setOnDemand(org.checks.fridgeCheck.id, true);
      const entry = currentEntryTime();

      const refused = await logEntry(org.checks.fridgeCheck.id, {
        values: { [FRIDGE_FIELD_ID]: 6 },
      });
      expect(refused.status).toBe(400);

      const response = await logEntry(org.checks.fridgeCheck.id, {
        values: { [FRIDGE_FIELD_ID]: 6 },
        correctiveNote: "Moved to the walk-in",
        ...entry,
      });

      expect(response.status).toBe(201);
      const record = checkRecordResponseSchema.parse(await response.json());
      expect(record).toMatchObject({
        kind: "on_demand",
        occurrenceId: null,
        checkScheduleId: null,
        checkVersionId: org.checks.fridgeCheck.versionId,
        result: "fail",
        ...entry,
      });

      const [row] = await db
        .select()
        .from(checkRecords)
        .where(eq(checkRecords.id, record.id));
      expect(row).toMatchObject({
        targetId: org.targets.fridge.id,
        targetName: org.targets.fridge.name,
        resolvedLimits: { [FRIDGE_FIELD_ID]: { min: 0, max: 5 } },
      });

      const readings = await db
        .select()
        .from(checkRecordReadings)
        .where(eq(checkRecordReadings.checkRecordId, record.id));
      expect(readings).toMatchObject([
        { targetId: org.targets.fridge.id, value: "6.0000", fails: true },
      ]);

      expect((await getToday()).onDemand.entries).toMatchObject([
        {
          kind: "on_demand",
          recordId: record.id,
          occurrenceId: null,
          checkScheduleId: null,
          targetName: org.targets.fridge.name,
          scheduledTime: entry.entryTime,
          result: "fail",
        },
      ]);
    });

    it("judges an entry against the item's range for the field's parameter, not the check's default", async () => {
      await setOnDemand(org.checks.fridgeCheck.id, true);
      const updated = await apiRequest(
        `/locations/${org.locations.main.id}/targets/${org.targets.fridge.id}`,
        {
          method: "PATCH",
          actor: asAdmin(org),
          body: JSON.stringify({
            name: org.targets.fridge.name,
            kind: "equipment",
            parentId: null,
            limits: {
              temperature: { min: null, max: 7 },
              humidity: { min: 80, max: 90 },
            },
          }),
        },
      );
      expect(updated.status).toBe(200);

      const response = await logEntry(org.checks.fridgeCheck.id, {
        values: { [FRIDGE_FIELD_ID]: 6 },
      });

      expect(response.status).toBe(201);
      const record = checkRecordResponseSchema.parse(await response.json());
      expect(record.result).toBe("pass");
      const [row] = await db
        .select()
        .from(checkRecords)
        .where(eq(checkRecords.id, record.id));
      expect(row?.resolvedLimits).toEqual({
        [FRIDGE_FIELD_ID]: { min: null, max: 7 },
      });
    });

    it("logs a whole-location check without an item, and refuses one with an item", async () => {
      await setOnDemand(org.checks.cleaning.id, true);
      const body = {
        checkVersionId: org.checks.cleaning.versionId,
        values: { [CLEANING_FIELD_ID]: true },
      };

      const withoutItem = await logEntry(org.checks.cleaning.id, {
        ...body,
        targetId: null,
      });
      const withItem = await logEntry(org.checks.cleaning.id, body);

      expect(withoutItem.status).toBe(201);
      expect(withItem.status).toBe(400);
    });

    it("refuses an entry filled against an older check version", async () => {
      await setOnDemand(org.checks.fridgeCheck.id, true);

      const response = await logEntry(org.checks.fridgeCheck.id, {
        checkVersionId: org.checks.cleaning.versionId,
      });

      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toMatchObject({
        error: API_ERROR_CODE.CHECK_VERSION_CHANGED,
      });
    });

    it("refuses an entry in the future", async () => {
      await setOnDemand(org.checks.fridgeCheck.id, true);
      const later = currentInstant().add({ milliseconds: 60 * 60_000 });

      const response = await logEntry(org.checks.fridgeCheck.id, {
        entryDate: zonedDateString(later, org.timeZone),
        entryTime: zonedTimeString(later, org.timeZone),
      });

      expect(response.status).toBe(400);
    });

    it("404s a check that is not logged when needed, or another organisation's", async () => {
      const other = await seedOrganization(db, { slug: "on-demand-other" });
      await setOnDemand(other.checks.fridgeCheck.id, true, other);

      const notFlagged = await logEntry(org.checks.fridgeCheck.id);
      const foreign = await logEntry(other.checks.fridgeCheck.id, {
        checkVersionId: other.checks.fridgeCheck.versionId,
      });

      expect(notFlagged.status).toBe(404);
      expect(foreign.status).toBe(404);
    });

    it("404s a missing item or one at another location", async () => {
      await setOnDemand(org.checks.fridgeCheck.id, true);

      // An admin may reach the annex, so this proves the item's location is checked.
      const elsewhere = await logEntry(
        org.checks.fridgeCheck.id,
        {},
        { locationId: org.locations.annex.id, actor: asAdmin(org) },
      );
      const noItem = await logEntry(org.checks.fridgeCheck.id, {
        targetId: null,
      });

      expect(elsewhere.status).toBe(404);
      expect(noItem.status).toBe(404);
    });
  });

  describe("editing and undoing an entry", () => {
    it("edits the answers, then undoes the entry", async () => {
      await setOnDemand(org.checks.fridgeCheck.id, true);
      const created = checkRecordResponseSchema.parse(
        await (await logEntry(org.checks.fridgeCheck.id)).json(),
      );
      const path = `/locations/${org.locations.main.id}/today/records/${created.id}`;

      const edited = await apiRequest(path, {
        method: "PUT",
        actor: asEmployee(org),
        body: JSON.stringify({
          values: { [FRIDGE_FIELD_ID]: 1 },
          seenRecordedAt: created.recordedAt,
        }),
      });
      expect(edited.status).toBe(200);
      expect(
        checkRecordResponseSchema.parse(await edited.json()),
      ).toMatchObject({
        entryDate: created.entryDate,
        entryTime: created.entryTime,
        values: { [FRIDGE_FIELD_ID]: { value: 1 } },
      });

      const undone = await apiRequest(path, {
        method: "DELETE",
        actor: asEmployee(org),
      });
      expect(undone.status).toBe(200);
      expect((await getToday()).onDemand.entries).toEqual([]);

      const records = await getRecords({ state: "voided" });
      expect(records.items.map((item) => item.id)).toEqual([created.id]);
    });
  });

  describe("Records", () => {
    it("lists on-demand entries in time order with scheduled checks", async () => {
      await setOnDemand(org.checks.fridgeCheck.id, true);
      const yesterday = addCalendarDays(today(), -1);
      const missedId = await seedOccurrence(db, org, {
        type: "cleaning",
        occurrenceDate: yesterday,
        scheduledTime: "09:00",
      });
      const entry = checkRecordResponseSchema.parse(
        await (
          await logEntry(org.checks.fridgeCheck.id, {
            entryDate: yesterday,
            entryTime: "08:30",
          })
        ).json(),
      );

      const page = await getRecords();
      const ids = page.items.map((item) => item.id);
      expect(ids.indexOf(entry.id)).toBeLessThan(ids.indexOf(missedId));
      expect(page.total).toBe(page.items.length);

      expect(page.items.find((item) => item.id === entry.id)).toMatchObject({
        kind: "on_demand",
        occurrenceId: null,
        checkScheduleId: null,
        availableAt: null,
        dueAt: null,
        entryDate: yesterday,
        entryTime: "08:30",
        displayState: "submitted",
        timing: "no_deadline",
      });
    });

    it("keeps on-demand entries out of the missed and open filters", async () => {
      await setOnDemand(org.checks.fridgeCheck.id, true);
      await logEntry(org.checks.fridgeCheck.id);

      const missedOrOpen = await getRecords({ state: "missed,open" });
      const submitted = await getRecords({ state: "submitted" });

      expect(missedOrOpen.items.some((item) => item.kind === "on_demand")).toBe(
        false,
      );
      expect(submitted.items.map((item) => item.kind)).toContain("on_demand");
      expect(submitted.total).toBe(submitted.items.length);
    });
  });

  describe("database", () => {
    it("refuses a record that has an occurrence but no schedule", async () => {
      const occurrenceId = await seedOccurrence(db, org, {
        type: "cleaning",
        occurrenceDate: today(),
      });

      let code: string | null = null;
      try {
        await db.insert(checkRecords).values({
          ...(await recordContextFor(db, occurrenceId)),
          checkScheduleId: null,
          values: {},
          result: "not_evaluated",
          createdByUserId: org.admin.userId,
          recordedAt: currentInstant(),
          recordedByUserId: org.admin.userId,
        });
      } catch (error) {
        code = postgresErrorCode(error);
      }

      expect(code).toBe(PG_ERROR.CHECK_VIOLATION);
    });
  });
});
