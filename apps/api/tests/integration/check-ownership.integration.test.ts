import {
  API_ERROR_CODE,
  todayResponseSchema,
  zonedDateString,
  zonedTimeString,
  type FormDefinition,
  currentInstant,
} from "@haccp/shared";
import { and, asc, eq, gte } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  checks,
  checkVersions,
  checkOccurrences,
  checkRecords,
  checkSchedules,
} from "../../src/core/db/schema/index.js";
import {
  createCheck,
  deleteCheck,
  listChecks,
  postCheck,
  saveCheck,
} from "./harness/checks.js";
import {
  CLEANING_DEFINITION,
  CLEANING_FIELD_ID,
  seedOrganization,
  type SeededOrg,
} from "./harness/fixtures.js";
import { apiRequest, asAdmin } from "./harness/request.js";

const EVERY_DAY = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

const CHANGED_DEFINITION: FormDefinition = {
  ...CLEANING_DEFINITION,
  fields: [
    ...CLEANING_DEFINITION.fields,
    {
      id: "note",
      type: "text",
      label: "Note",
      required: false,
      multiline: false,
    },
  ],
};

/** A check belongs to one location: nothing done at one reaches another. */
describe("check ownership by location", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "ownership" });
  });

  const admin = () => asAdmin(org);
  const main = () => org.locations.main.id;
  const annex = () => org.locations.annex.id;
  const today = () => zonedDateString(currentInstant(), org.timeZone);

  async function onDemandIds(locationId: string): Promise<string[]> {
    const response = await apiRequest(
      `/locations/${locationId}/today?date=${today()}`,
      { actor: admin() },
    );
    expect(response.status).toBe(200);
    return todayResponseSchema
      .parse(await response.json())
      .onDemand.checks.map((check) => check.checkId);
  }

  /** Everything a check at the location is made of, so an untouched location compares equal. */
  async function snapshot(locationId: string) {
    return {
      checks: await db
        .select()
        .from(checks)
        .where(eq(checks.locationId, locationId))
        .orderBy(asc(checks.id)),
      versions: await db
        .select()
        .from(checkVersions)
        .where(eq(checkVersions.locationId, locationId))
        .orderBy(asc(checkVersions.id)),
      schedules: await db
        .select()
        .from(checkSchedules)
        .where(eq(checkSchedules.locationId, locationId))
        .orderBy(asc(checkSchedules.id)),
      upcoming: await db
        .select()
        .from(checkOccurrences)
        .where(
          and(
            eq(checkOccurrences.locationId, locationId),
            gte(checkOccurrences.occurrenceDate, today()),
          ),
        )
        .orderBy(asc(checkOccurrences.id)),
    };
  }

  it("a check created at one location does not exist at another", async () => {
    const check = await createCheck(admin(), main(), { name: "Fridge log" });

    const annexList = await listChecks(admin(), annex());
    expect(annexList.items.map((item) => item.check.id)).not.toContain(
      check.check.id,
    );

    const path = `/locations/${annex()}/checks/${check.check.id}`;
    expect((await apiRequest(path, { actor: admin() })).status).toBe(404);
    const save = await apiRequest(path, {
      method: "PUT",
      actor: admin(),
      body: JSON.stringify({
        name: "Hijacked",
        category: check.check.category,
        appliesTo: check.check.appliesTo,
        onDemand: false,
        definition: check.check.latestVersion.definition,
        schedules: [],
        base: { updatedAt: check.check.updatedAt, schedules: [] },
      }),
    });
    expect(save.status).toBe(404);
    expect((await deleteCheck(admin(), annex(), check.check.id)).status).toBe(
      404,
    );

    const [row] = await db
      .select({ name: checks.name, archivedAt: checks.archivedAt })
      .from(checks)
      .where(eq(checks.id, check.check.id));
    expect(row).toEqual({ name: "Fridge log", archivedAt: null });
  });

  it("the same name is accepted at two locations and refused twice at one", async () => {
    await createCheck(admin(), main(), { name: "Opening checks" });

    const elsewhere = await postCheck(admin(), annex(), {
      name: "Opening checks",
    });
    expect(elsewhere.status).toBe(201);

    const again = await postCheck(admin(), main(), { name: "opening CHECKS" });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({
      error: API_ERROR_CODE.CHECK_NAME_EXISTS,
    });
  });

  it("two simultaneous creates of one name give one 201 and one 409", async () => {
    const [first, second] = await Promise.all([
      postCheck(admin(), main(), { name: "Race" }),
      postCheck(admin(), main(), { name: "Race" }),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
  });

  it("a deleted check frees its name at that location", async () => {
    const first = await createCheck(admin(), main(), { name: "Weekly clean" });
    expect((await deleteCheck(admin(), main(), first.check.id)).status).toBe(
      204,
    );

    const again = await postCheck(admin(), main(), { name: "Weekly clean" });

    expect(again.status).toBe(201);
  });

  it("a when-needed check is on Today only at its own location", async () => {
    const check = await createCheck(admin(), main(), {
      name: "Delivery",
      category: "cleaning",
      appliesTo: "location",
      onDemand: true,
      definition: CLEANING_DEFINITION,
    });

    expect(await onDemandIds(main())).toContain(check.check.id);
    expect(await onDemandIds(annex())).not.toContain(check.check.id);

    const anHourAgo = currentInstant().subtract({
      milliseconds: 60 * 60 * 1000,
    });
    const logAt = (locationId: string) =>
      apiRequest(
        `/locations/${locationId}/today/checks/${check.check.id}/records`,
        {
          method: "POST",
          actor: admin(),
          body: JSON.stringify({
            checkVersionId: check.check.latestVersion.id,
            targetId: null,
            values: { [CLEANING_FIELD_ID]: true },
            entryDate: zonedDateString(anHourAgo, org.timeZone),
            entryTime: zonedTimeString(anHourAgo, org.timeZone),
          }),
        },
      );

    expect((await logAt(annex())).status).toBe(404);
    expect((await logAt(main())).status).toBe(201);
    const records = await db
      .select({ id: checkRecords.id })
      .from(checkRecords)
      .where(eq(checkRecords.locationId, annex()));
    expect(records).toEqual([]);
  });

  it("editing or deleting at one location leaves the other untouched", async () => {
    await createCheck(admin(), annex(), {
      name: "Fridge check",
      category: "cleaning",
      appliesTo: "location",
      definition: CLEANING_DEFINITION,
      schedules: [{ weekdays: [...EVERY_DAY], scheduledTimes: ["23:59"] }],
    });
    const before = await snapshot(annex());
    expect(before.checks.length).toBeGreaterThan(0);
    expect(before.upcoming.length).toBeGreaterThan(0);

    const renamed = await saveCheck(admin(), main(), org.checks.cleaning.id, {
      name: "Renamed",
      definition: CHANGED_DEFINITION,
    });
    expect(renamed.status).toBe(200);
    const deleted = await deleteCheck(
      admin(),
      main(),
      org.checks.fridgeCheck.id,
    );
    expect(deleted.status).toBe(204);

    expect(await snapshot(annex())).toEqual(before);
  });
});
