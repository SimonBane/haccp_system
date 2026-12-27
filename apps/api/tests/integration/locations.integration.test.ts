import {
  API_ERROR_CODE,
  getWeekdayFromDate,
  locationResponseSchema,
  zonedDateString,
  zonedTimeString,
  currentInstant,
} from "@haccp/shared";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  checkOccurrences,
  checkSchedules,
  checkVersions,
  checks,
  reminders,
  targets,
} from "../../src/core/db/schema/index.js";
import { createCheck, deleteCheck } from "./harness/checks.js";
import {
  CLEANING_DEFINITION,
  CLEANING_FIELD_ID,
  seedOrganization,
  type SeededOrg,
} from "./harness/fixtures.js";
import { apiRequest, asAdmin } from "./harness/request.js";

describe("Locations", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "locations" });
  });

  it("creates and renames a location", async () => {
    const createdResponse = await apiRequest("/locations", {
      method: "POST",
      actor: asAdmin(org),
      body: JSON.stringify({ name: "Bakery" }),
    });

    expect(createdResponse.status).toBe(201);
    const created = locationResponseSchema.parse(await createdResponse.json());
    expect(created.name).toBe("Bakery");
    expect(created.organizationId).toBe(org.organizationId);
    expect(created.isDefault).toBe(false);

    const renamedResponse = await apiRequest(`/locations/${created.id}`, {
      method: "PATCH",
      actor: asAdmin(org),
      body: JSON.stringify({ name: "Pastry" }),
    });

    expect(renamedResponse.status).toBe(200);
    const renamed = locationResponseSchema.parse(await renamedResponse.json());
    expect(renamed.id).toBe(created.id);
    expect(renamed.name).toBe("Pastry");
  });

  async function createLocation(name: string) {
    const response = await apiRequest("/locations", {
      method: "POST",
      actor: asAdmin(org),
      body: JSON.stringify({ name }),
    });
    return locationResponseSchema.parse(await response.json());
  }

  function deleteLocation(locationId: string) {
    return apiRequest(`/locations/${locationId}`, {
      method: "DELETE",
      actor: asAdmin(org),
    });
  }

  async function rowsAt(locationId: string) {
    const count = async (table: typeof checks | typeof targets) =>
      (await db.select().from(table).where(eq(table.locationId, locationId)))
        .length;
    return {
      checks: await count(checks),
      versions: (
        await db
          .select()
          .from(checkVersions)
          .where(eq(checkVersions.locationId, locationId))
      ).length,
      schedules: (
        await db
          .select()
          .from(checkSchedules)
          .where(eq(checkSchedules.locationId, locationId))
      ).length,
      occurrences: (
        await db
          .select()
          .from(checkOccurrences)
          .where(eq(checkOccurrences.locationId, locationId))
      ).length,
      targets: await count(targets),
    };
  }

  it.each([
    ["malformed", 400, { body: "{" }],
    ["missing", 400, {}],
    [
      "not JSON",
      415,
      { body: "Bar", headers: { "content-type": "text/plain" } },
    ],
  ])("refuses a body that is %s", async (_, status, request) => {
    const response = await apiRequest("/locations", {
      method: "POST",
      actor: asAdmin(org),
      ...request,
    });

    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({
      error: API_ERROR_CODE.VALIDATION,
    });
  });

  it("deletes a location whose checks and items were all deleted, with what they left behind", async () => {
    const kiosk = await createLocation("Kiosk");
    const itemResponse = await apiRequest(`/locations/${kiosk.id}/targets`, {
      method: "POST",
      actor: asAdmin(org),
      body: JSON.stringify({ name: "Kiosk fridge", kind: "equipment" }),
    });
    const item = (await itemResponse.json()) as { id: string };
    const today = zonedDateString(currentInstant(), org.timeZone);
    const check = await createCheck(asAdmin(org), kiosk.id, {
      schedules: [
        {
          weekdays: [getWeekdayFromDate(today)],
          scheduledTimes: ["23:59"],
          targets: [{ targetId: item.id }],
        },
      ],
      reminders: [{ offsetMinutes: -10 }],
    });
    // An opened occurrence outlives the check's delete as history.
    await db.insert(checkOccurrences).values({
      locationId: kiosk.id,
      checkScheduleId: check.schedules[0].id,
      occurrenceDate: today,
      scheduledTime: "00:01",
      availableAt: currentInstant().subtract({ milliseconds: 60_000 }),
      dueAt: null,
      title: check.check.name,
      checkVersionId: check.check.latestVersion.id,
      targetId: item.id,
      targetName: "Kiosk fridge",
      resolvedLimits: {},
    });
    expect(
      (await deleteCheck(asAdmin(org), kiosk.id, check.check.id)).status,
    ).toBe(204);
    const itemDelete = await apiRequest(
      `/locations/${kiosk.id}/targets/${item.id}`,
      { method: "DELETE", actor: asAdmin(org) },
    );
    expect(itemDelete.status).toBe(204);
    expect((await rowsAt(kiosk.id)).occurrences).toBeGreaterThan(0);

    const response = await deleteLocation(kiosk.id);

    expect(response.status).toBe(204);
    expect(await rowsAt(kiosk.id)).toEqual({
      checks: 0,
      versions: 0,
      schedules: 0,
      occurrences: 0,
      targets: 0,
    });
  });

  it("is not held up by a reminder left on a deleted check", async () => {
    const kiosk = await createLocation("Kiosk");
    const { check } = await createCheck(asAdmin(org), kiosk.id);
    await deleteCheck(asAdmin(org), kiosk.id, check.id);
    await db.insert(reminders).values({
      organizationId: org.organizationId,
      locationId: kiosk.id,
      checkId: check.id,
      offsetMinutes: 5,
    });

    expect((await deleteLocation(kiosk.id)).status).toBe(204);
  });

  it("refuses to delete a location that holds records, even of a deleted check", async () => {
    const kiosk = await createLocation("Kiosk");
    const check = await createCheck(asAdmin(org), kiosk.id, {
      category: "cleaning",
      appliesTo: "location",
      onDemand: true,
      definition: CLEANING_DEFINITION,
    });
    const instant = currentInstant().subtract({ milliseconds: 60 * 60_000 });
    const logged = await apiRequest(
      `/locations/${kiosk.id}/today/checks/${check.check.id}/records`,
      {
        method: "POST",
        actor: asAdmin(org),
        body: JSON.stringify({
          checkVersionId: check.check.latestVersion.id,
          targetId: null,
          values: { [CLEANING_FIELD_ID]: true },
          entryDate: zonedDateString(instant, org.timeZone),
          entryTime: zonedTimeString(instant, org.timeZone),
        }),
      },
    );
    expect(logged.status).toBe(201);
    expect(
      (await deleteCheck(asAdmin(org), kiosk.id, check.check.id)).status,
    ).toBe(204);

    const response = await deleteLocation(kiosk.id);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: API_ERROR_CODE.LOCATION_HAS_DEPENDENCIES,
    });
    expect((await rowsAt(kiosk.id)).checks).toBe(1);
  });

  it("refuses to delete a location with a check still in use", async () => {
    const kiosk = await createLocation("Kiosk");
    await createCheck(asAdmin(org), kiosk.id, { name: "Temp" });

    const response = await deleteLocation(kiosk.id);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: API_ERROR_CODE.LOCATION_HAS_DEPENDENCIES,
    });
  });
});
