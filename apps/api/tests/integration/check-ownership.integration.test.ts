import {
  API_ERROR_CODE,
  todayResponseSchema,
  zonedDateString,
  zonedTimeString,
  type FormDefinition,
} from "@haccp/shared";
import { and, asc, eq, gte } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  forms,
  formVersions,
  taskOccurrences,
  taskRecords,
  taskTemplates,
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
  const today = () => zonedDateString(new Date(), org.timeZone);

  async function onDemandIds(locationId: string): Promise<string[]> {
    const response = await apiRequest(
      `/locations/${locationId}/today?date=${today()}`,
      { actor: admin() },
    );
    expect(response.status).toBe(200);
    return todayResponseSchema
      .parse(await response.json())
      .onDemand.forms.map((form) => form.formId);
  }

  /** Everything a check at the location is made of, so an untouched location compares equal. */
  async function snapshot(locationId: string) {
    return {
      forms: await db
        .select()
        .from(forms)
        .where(eq(forms.locationId, locationId))
        .orderBy(asc(forms.id)),
      versions: await db
        .select()
        .from(formVersions)
        .where(eq(formVersions.locationId, locationId))
        .orderBy(asc(formVersions.id)),
      schedules: await db
        .select()
        .from(taskTemplates)
        .where(eq(taskTemplates.locationId, locationId))
        .orderBy(asc(taskTemplates.id)),
      upcoming: await db
        .select()
        .from(taskOccurrences)
        .where(
          and(
            eq(taskOccurrences.locationId, locationId),
            gte(taskOccurrences.occurrenceDate, today()),
          ),
        )
        .orderBy(asc(taskOccurrences.id)),
    };
  }

  it("a check created at one location does not exist at another", async () => {
    const check = await createCheck(admin(), main(), { name: "Fridge log" });

    const annexList = await listChecks(admin(), annex());
    expect(annexList.items.map((item) => item.form.id)).not.toContain(
      check.form.id,
    );

    const path = `/locations/${annex()}/checks/${check.form.id}`;
    expect((await apiRequest(path, { actor: admin() })).status).toBe(404);
    const save = await apiRequest(path, {
      method: "PUT",
      actor: admin(),
      body: JSON.stringify({
        name: "Hijacked",
        category: check.form.category,
        appliesTo: check.form.appliesTo,
        onDemand: false,
        definition: check.form.latestVersion.definition,
        schedules: [],
        base: { updatedAt: check.form.updatedAt, schedules: [] },
      }),
    });
    expect(save.status).toBe(404);
    expect((await deleteCheck(admin(), annex(), check.form.id)).status).toBe(
      404,
    );

    const [row] = await db
      .select({ name: forms.name, archivedAt: forms.archivedAt })
      .from(forms)
      .where(eq(forms.id, check.form.id));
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
      error: API_ERROR_CODE.FORM_NAME_EXISTS,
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
    expect((await deleteCheck(admin(), main(), first.form.id)).status).toBe(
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

    expect(await onDemandIds(main())).toContain(check.form.id);
    expect(await onDemandIds(annex())).not.toContain(check.form.id);

    const anHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const logAt = (locationId: string) =>
      apiRequest(
        `/locations/${locationId}/today/forms/${check.form.id}/records`,
        {
          method: "POST",
          actor: admin(),
          body: JSON.stringify({
            formVersionId: check.form.latestVersion.id,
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
      .select({ id: taskRecords.id })
      .from(taskRecords)
      .where(eq(taskRecords.locationId, annex()));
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
    expect(before.forms.length).toBeGreaterThan(0);
    expect(before.upcoming.length).toBeGreaterThan(0);

    const renamed = await saveCheck(admin(), main(), org.forms.cleaning.id, {
      name: "Renamed",
      definition: CHANGED_DEFINITION,
    });
    expect(renamed.status).toBe(200);
    const deleted = await deleteCheck(
      admin(),
      main(),
      org.forms.fridgeCheck.id,
    );
    expect(deleted.status).toBe(204);

    expect(await snapshot(annex())).toEqual(before);
  });
});
