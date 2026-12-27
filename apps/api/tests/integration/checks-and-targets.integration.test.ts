import {
  API_ERROR_CODE,
  checkResponseSchema,
  targetListResponseSchema,
  targetResponseSchema,
  type FormDefinition,
  currentInstant,
} from "@haccp/shared";
import { and, eq, gt } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  checkOccurrences,
  checkSchedules,
  checkScheduleTargets,
} from "../../src/core/db/schema/index.js";
import {
  addSchedule,
  createCheck,
  deleteCheck,
  listChecks,
  postCheck,
  saveCheck,
} from "./harness/checks.js";
import {
  CLEANING_DEFINITION,
  FRIDGE_CHECK_DEFINITION,
  FRIDGE_FIELD_ID,
  seedTwoTenants,
  type TwoTenantWorld,
} from "./harness/fixtures.js";
import { apiRequest, asAdmin, asEmployee } from "./harness/request.js";

describe("Equipment & areas and checks (HTTP)", () => {
  let world: TwoTenantWorld;

  beforeEach(async () => {
    world = await seedTwoTenants(db);
  });

  function asAlpha(method: string, body?: unknown) {
    return {
      method,
      actor: asAdmin(world.alpha),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    };
  }

  describe("targets", () => {
    const targetsPath = (locationId: string) =>
      `/locations/${locationId}/targets`;

    async function createArea(name: string, parentId: string | null = null) {
      const response = await apiRequest(
        targetsPath(world.alpha.locations.main.id),
        asAlpha("POST", { name, kind: "area", parentId }),
      );
      expect(response.status).toBe(201);
      return targetResponseSchema.parse(await response.json());
    }

    it("lists targets with the number of active schedules checking them", async () => {
      const response = await apiRequest(
        targetsPath(world.alpha.locations.main.id),
        asAlpha("GET"),
      );

      expect(response.status).toBe(200);
      const body = targetListResponseSchema.parse(await response.json());
      expect(body.items).toEqual([
        expect.objectContaining({
          id: world.alpha.targets.fridge.id,
          kind: "equipment",
          scheduleCount: 1,
        }),
      ]);
    });

    it("stores an item's own range and refuses one on a component", async () => {
      const kitchen = await createArea("Kitchen", null);
      const range = { temperature: { min: null, max: 16 } };

      const room = await apiRequest(
        targetsPath(world.alpha.locations.main.id),
        asAlpha("POST", { name: "Cutting room", kind: "area", limits: range }),
      );
      const walls = await apiRequest(
        targetsPath(world.alpha.locations.main.id),
        asAlpha("POST", {
          name: "Walls",
          kind: "component",
          parentId: kitchen.id,
          limits: range,
        }),
      );

      expect(room.status).toBe(201);
      expect(targetResponseSchema.parse(await room.json()).limits).toEqual(
        range,
      );
      expect(walls.status).toBe(400);
    });

    it("creates equipment inside an area", async () => {
      const kitchen = await createArea("Kitchen");

      const response = await apiRequest(
        targetsPath(world.alpha.locations.main.id),
        asAlpha("POST", {
          name: "Prep table",
          kind: "equipment",
          parentId: kitchen.id,
        }),
      );

      expect(response.status).toBe(201);
      expect(targetResponseSchema.parse(await response.json())).toMatchObject({
        name: "Prep table",
        kind: "equipment",
        parentId: kitchen.id,
        scheduleCount: 0,
      });
    });

    it("refuses to place anything inside equipment", async () => {
      const response = await apiRequest(
        targetsPath(world.alpha.locations.main.id),
        asAlpha("POST", {
          name: "Top shelf",
          kind: "equipment",
          parentId: world.alpha.targets.fridge.id,
        }),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: API_ERROR_CODE.TARGET_PARENT_NOT_AREA,
      });
    });

    it("refuses a kind the database does not know", async () => {
      const response = await apiRequest(
        targetsPath(world.alpha.locations.main.id),
        asAlpha("POST", { name: "Van", kind: "vehicle" }),
      );

      expect(response.status).toBe(400);
    });

    it("refuses a parent from another location", async () => {
      const kitchen = await createArea("Kitchen");

      const response = await apiRequest(
        targetsPath(world.alpha.locations.annex.id),
        asAlpha("POST", {
          name: "Annex shelf",
          kind: "equipment",
          parentId: kitchen.id,
        }),
      );

      expect(response.status).toBe(404);
    });

    it("refuses to nest an area inside its own child", async () => {
      const kitchen = await createArea("Kitchen");
      const coldRoom = await createArea("Cold room", kitchen.id);

      const response = await apiRequest(
        `${targetsPath(world.alpha.locations.main.id)}/${kitchen.id}`,
        asAlpha("PATCH", {
          name: "Kitchen",
          kind: "area",
          parentId: coldRoom.id,
        }),
      );

      expect(response.status).toBe(400);
    });

    it("changes an item's kind while a schedule checks it, but not an area that holds items", async () => {
      const fridgeAsArea = await apiRequest(
        `${targetsPath(world.alpha.locations.main.id)}/${world.alpha.targets.fridge.id}`,
        asAlpha("PATCH", {
          name: world.alpha.targets.fridge.name,
          kind: "area",
        }),
      );
      expect(fridgeAsArea.status).toBe(200);

      const kitchen = await createArea("Kitchen");
      await createArea("Cold room", kitchen.id);
      const kitchenAsEquipment = await apiRequest(
        `${targetsPath(world.alpha.locations.main.id)}/${kitchen.id}`,
        asAlpha("PATCH", { name: "Kitchen", kind: "equipment" }),
      );
      expect(kitchenAsEquipment.status).toBe(409);
      expect(await kitchenAsEquipment.json()).toMatchObject({
        error: API_ERROR_CODE.TARGET_KIND_IN_USE,
      });
    });

    it("archives a target: hidden from the list, unlinked from schedules, name reusable", async () => {
      const removed = await apiRequest(
        `${targetsPath(world.alpha.locations.main.id)}/${world.alpha.targets.fridge.id}`,
        asAlpha("DELETE"),
      );
      expect(removed.status).toBe(204);

      const list = targetListResponseSchema.parse(
        await (
          await apiRequest(
            targetsPath(world.alpha.locations.main.id),
            asAlpha("GET"),
          )
        ).json(),
      );
      expect(list.items).toEqual([]);

      const links = await db
        .select()
        .from(checkScheduleTargets)
        .where(
          eq(checkScheduleTargets.targetId, world.alpha.targets.fridge.id),
        );
      expect(links).toEqual([]);

      const recreated = await apiRequest(
        targetsPath(world.alpha.locations.main.id),
        asAlpha("POST", {
          name: world.alpha.targets.fridge.name,
          kind: "equipment",
        }),
      );
      expect(recreated.status).toBe(201);
    });

    it("refuses a duplicate active name at the same location", async () => {
      const response = await apiRequest(
        targetsPath(world.alpha.locations.main.id),
        asAlpha("POST", {
          name: world.alpha.targets.fridge.name,
          kind: "equipment",
        }),
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: API_ERROR_CODE.TARGET_NAME_EXISTS,
      });
    });

    it("creates components inside areas, repeating a name only across areas", async () => {
      const kitchen = await createArea("Kitchen");
      const bar = await createArea("Bar");
      const createComponent = (parentId: string | null) =>
        apiRequest(
          targetsPath(world.alpha.locations.main.id),
          asAlpha("POST", { name: "Walls", kind: "component", parentId }),
        );

      const kitchenWalls = await createComponent(kitchen.id);
      expect(kitchenWalls.status).toBe(201);
      expect(
        targetResponseSchema.parse(await kitchenWalls.json()),
      ).toMatchObject({
        kind: "component",
        parentId: kitchen.id,
      });
      expect((await createComponent(bar.id)).status).toBe(201);

      const duplicate = await createComponent(kitchen.id);
      expect(duplicate.status).toBe(409);
      expect(await duplicate.json()).toMatchObject({
        error: API_ERROR_CODE.TARGET_NAME_EXISTS,
      });
      expect((await createComponent(null)).status).toBe(400);
    });

    it("refuses to place a component inside equipment", async () => {
      const response = await apiRequest(
        targetsPath(world.alpha.locations.main.id),
        asAlpha("POST", {
          name: "Door",
          kind: "component",
          parentId: world.alpha.targets.fridge.id,
        }),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: API_ERROR_CODE.TARGET_PARENT_NOT_AREA,
      });
    });

    describe("duplicate", () => {
      const mainId = () => world.alpha.locations.main.id;

      async function createIn(
        name: string,
        kind: "equipment" | "area" | "component",
        parentId: string | null,
        limits: Record<string, unknown> = {},
      ) {
        const response = await apiRequest(
          targetsPath(mainId()),
          asAlpha("POST", { name, kind, parentId, limits }),
        );
        expect(response.status).toBe(201);
        return targetResponseSchema.parse(await response.json());
      }

      async function listAll() {
        const response = await apiRequest(
          targetsPath(mainId()),
          asAlpha("GET"),
        );
        return targetListResponseSchema.parse(await response.json()).items;
      }

      const duplicate = (sourceId: string, body: unknown) =>
        apiRequest(
          `${targetsPath(mainId())}/${sourceId}/duplicate`,
          asAlpha("POST", body),
        );

      // Kitchen ⟵ Cold room ⟵ Fish fridge; Kitchen ⟵ Walls
      async function seedKitchen() {
        const kitchen = await createIn("Kitchen", "area", null, {
          temperature: { min: 10, max: 25 },
        });
        const cold = await createIn("Cold room", "area", kitchen.id);
        const fridge = await createIn("Fish fridge", "equipment", cold.id, {
          temperature: { min: 0, max: 4 },
        });
        const walls = await createIn("Walls", "component", kitchen.id);
        return { kitchen, cold, fridge, walls };
      }

      it("copies an area with everything inside it, keeping ranges and nesting", async () => {
        const { kitchen, cold, fridge, walls } = await seedKitchen();

        const response = await duplicate(kitchen.id, {
          target: {
            name: "Kitchen 2",
            kind: "area",
            parentId: null,
            limits: { temperature: { min: 10, max: 25 } },
          },
          contents: [
            { sourceId: cold.id, name: "Cold room 2" },
            { sourceId: fridge.id, name: "Fish fridge 2" },
            { sourceId: walls.id, name: "Walls" },
          ],
        });

        expect(response.status).toBe(201);
        const copy = targetResponseSchema.parse(await response.json());
        expect(copy).toMatchObject({
          name: "Kitchen 2",
          kind: "area",
          parentId: null,
        });

        const items = await listAll();
        const byName = (name: string, parentId: string) =>
          items.find(
            (item) => item.name === name && item.parentId === parentId,
          );
        const coldCopy = byName("Cold room 2", copy.id);
        expect(coldCopy).toMatchObject({ kind: "area", limits: {} });
        expect(byName("Fish fridge 2", coldCopy!.id)).toMatchObject({
          kind: "equipment",
          limits: { temperature: { min: 0, max: 4 } },
          scheduleCount: 0,
        });
        expect(byName("Walls", copy.id)).toMatchObject({ kind: "component" });
        expect(
          items.filter((item) => item.parentId === kitchen.id),
        ).toHaveLength(2);
      });

      it("copies only the area when no contents are named", async () => {
        const { kitchen } = await seedKitchen();
        const before = (await listAll()).length;

        const response = await duplicate(kitchen.id, {
          target: { name: "Kitchen 2", kind: "area", parentId: null },
        });

        expect(response.status).toBe(201);
        expect(await listAll()).toHaveLength(before + 1);
      });

      it("refuses contents from outside the copied area and writes nothing", async () => {
        const { kitchen, cold } = await seedKitchen();
        const before = (await listAll()).length;

        const response = await duplicate(kitchen.id, {
          target: { name: "Kitchen 2", kind: "area", parentId: null },
          contents: [
            { sourceId: cold.id, name: "Cold room 2" },
            { sourceId: world.alpha.targets.fridge.id, name: "Fridge 2" },
          ],
        });

        expect(response.status).toBe(400);
        expect(await listAll()).toHaveLength(before);
      });

      it("refuses an item whose own area is left out of the copy", async () => {
        const { kitchen, fridge } = await seedKitchen();

        const response = await duplicate(kitchen.id, {
          target: { name: "Kitchen 2", kind: "area", parentId: null },
          contents: [{ sourceId: fridge.id, name: "Fish fridge 2" }],
        });

        expect(response.status).toBe(400);
      });

      it("rolls the whole copy back when one name is taken", async () => {
        const { kitchen, cold } = await seedKitchen();
        const before = (await listAll()).length;

        const response = await duplicate(kitchen.id, {
          target: { name: "Kitchen 2", kind: "area", parentId: null },
          contents: [
            { sourceId: cold.id, name: world.alpha.targets.fridge.name },
          ],
        });

        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({
          error: API_ERROR_CODE.TARGET_NAME_EXISTS,
        });
        expect(await listAll()).toHaveLength(before);
      });

      it("cannot copy another organisation's item", async () => {
        const response = await duplicate(world.beta.targets.fridge.id, {
          target: { name: "Stolen fridge", kind: "equipment", parentId: null },
        });

        expect(response.status).toBe(404);
      });

      it("is admin-only", async () => {
        const response = await apiRequest(
          `${targetsPath(mainId())}/${world.alpha.targets.fridge.id}/duplicate`,
          {
            method: "POST",
            actor: asEmployee(world.alpha),
            body: JSON.stringify({
              target: { name: "Fridge 2", kind: "equipment", parentId: null },
            }),
          },
        );

        expect(response.status).toBe(403);
      });
    });

    it("is admin-only for writes", async () => {
      const response = await apiRequest(
        targetsPath(world.alpha.locations.main.id),
        {
          method: "POST",
          actor: asEmployee(world.alpha),
          body: JSON.stringify({ name: "Kitchen", kind: "area" }),
        },
      );

      expect(response.status).toBe(403);
    });
  });

  describe("checks", () => {
    const withDoorCheck: FormDefinition = {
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
    };

    const admin = () => asAdmin(world.alpha);
    const main = () => world.alpha.locations.main.id;

    function saveFridgeCheck(change: Parameters<typeof saveCheck>[3]) {
      return saveCheck(
        admin(),
        main(),
        world.alpha.checks.fridgeCheck.id,
        change,
      );
    }

    it("lists the location's checks with their latest version", async () => {
      const { items } = await listChecks(admin(), main());

      expect(items.map((item) => item.check.name).sort()).toEqual([
        "Cleaning",
        "Fridge check",
      ]);
      expect(
        items.every((item) => item.check.latestVersion.version === 1),
      ).toBe(true);
    });

    it("counts only active schedules per check", async () => {
      await db
        .update(checkSchedules)
        .set({ archivedAt: currentInstant() })
        .where(eq(checkSchedules.id, world.alpha.schedules.cleaning.id));

      const { items } = await listChecks(admin(), main());

      const countByName = Object.fromEntries(
        items.map((item) => [item.check.name, item.schedules.length]),
      );
      expect(countByName).toEqual({ "Fridge check": 1, Cleaning: 0 });
    });

    it("creates a check with version 1", async () => {
      const response = await postCheck(admin(), main(), {
        name: "Goods-in check",
        category: "goods_in",
        appliesTo: "location",
        definition: CLEANING_DEFINITION,
      });

      expect(response.status).toBe(201);
      const { check } = checkResponseSchema.parse(await response.json());
      expect(check.latestVersion.version).toBe(1);
      expect(check.appliesTo).toBe("location");
    });

    it("changes applies-to freely while no schedule uses the check", async () => {
      const created = await createCheck(admin(), main(), {
        name: "Room inspection",
        category: "hygiene",
        appliesTo: "location",
        definition: CLEANING_DEFINITION,
      });

      const response = await saveCheck(admin(), main(), created.check.id, {
        appliesTo: "per_item",
      });

      expect(response.status).toBe(200);
      expect(
        checkResponseSchema.parse(await response.json()).check.appliesTo,
      ).toBe("per_item");
    });

    it("rejects a definition with duplicate field ids", async () => {
      const response = await postCheck(admin(), main(), {
        name: "Broken",
        category: "hygiene",
        appliesTo: "location",
        definition: {
          ...CLEANING_DEFINITION,
          fields: [
            ...CLEANING_DEFINITION.fields,
            ...CLEANING_DEFINITION.fields,
          ],
        },
      });

      expect(response.status).toBe(400);
    });

    it("publishes the next version and leaves an unchanged one alone", async () => {
      const published = await saveFridgeCheck({ definition: withDoorCheck });
      expect(published.status).toBe(200);
      expect(
        checkResponseSchema.parse(await published.json()).check.latestVersion
          .version,
      ).toBe(2);

      const repeated = await saveFridgeCheck({ definition: withDoorCheck });
      expect(
        checkResponseSchema.parse(await repeated.json()).check.latestVersion
          .version,
      ).toBe(2);
    });

    it("keeps judging an item by its own range after a new version", async () => {
      const fridge = world.alpha.targets.fridge;
      const updated = await apiRequest(
        `/locations/${world.alpha.locations.main.id}/targets/${fridge.id}`,
        asAlpha("PATCH", {
          name: fridge.name,
          kind: "equipment",
          limits: { temperature: { min: null, max: 2 } },
        }),
      );
      expect(updated.status).toBe(200);

      const published = await saveFridgeCheck({ definition: withDoorCheck });
      expect(published.status).toBe(200);
      const versionId = checkResponseSchema.parse(await published.json()).check
        .latestVersion.id;

      const upcoming = await db
        .select()
        .from(checkOccurrences)
        .where(eq(checkOccurrences.checkVersionId, versionId));
      expect(upcoming.length).toBeGreaterThan(0);
      expect(
        upcoming.every(
          (row) =>
            row.resolvedLimits[FRIDGE_FIELD_ID]?.max === 2 &&
            row.resolvedLimits[FRIDGE_FIELD_ID]?.min === null,
        ),
      ).toBe(true);
    });

    it("judges each field of one item by the item's range for what it measures", async () => {
      const fridge = world.alpha.targets.fridge;
      const updated = await apiRequest(
        `/locations/${world.alpha.locations.main.id}/targets/${fridge.id}`,
        asAlpha("PATCH", {
          name: fridge.name,
          kind: "equipment",
          limits: {
            temperature: { min: 0, max: 4 },
            humidity: { min: 80, max: 90 },
          },
        }),
      );
      expect(updated.status).toBe(200);

      const withHumidity: FormDefinition = {
        ...FRIDGE_CHECK_DEFINITION,
        fields: [
          ...FRIDGE_CHECK_DEFINITION.fields,
          {
            id: "humidity",
            type: "measurement",
            label: "Humidity",
            required: true,
            parameter: "humidity",
            unit: "percent",
            limits: { min: null, max: 95 },
          },
        ],
      };
      const published = await saveFridgeCheck({ definition: withHumidity });
      expect(published.status).toBe(200);
      const versionId = checkResponseSchema.parse(await published.json()).check
        .latestVersion.id;

      const upcoming = await db
        .select()
        .from(checkOccurrences)
        .where(eq(checkOccurrences.checkVersionId, versionId));
      expect(upcoming.length).toBeGreaterThan(0);
      for (const row of upcoming) {
        expect(row.resolvedLimits).toEqual({
          [FRIDGE_FIELD_ID]: { min: 0, max: 4 },
          humidity: { min: 80, max: 90 },
        });
      }
    });

    it("refuses a version that switches a published field to another parameter", async () => {
      const switched: FormDefinition = {
        ...FRIDGE_CHECK_DEFINITION,
        fields: FRIDGE_CHECK_DEFINITION.fields.map((field) =>
          field.type === "measurement"
            ? { ...field, parameter: "humidity", unit: "percent" }
            : field,
        ),
      };

      const response = await saveFridgeCheck({ definition: switched });

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: API_ERROR_CODE.FORM_FIELD_PARAMETER_CHANGED,
        details: { fieldIds: [FRIDGE_FIELD_ID] },
      });
    });

    it("refuses an item range for a measurement that always uses the check's limits", async () => {
      const fridge = world.alpha.targets.fridge;
      const response = await apiRequest(
        `/locations/${world.alpha.locations.main.id}/targets/${fridge.id}`,
        asAlpha("PATCH", {
          name: fridge.name,
          kind: "equipment",
          limits: { ph: { min: 4, max: 6 } },
        }),
      );

      expect(response.status).toBe(400);
    });

    async function scheduleFridgeCheck(): Promise<string> {
      const { id } = await addSchedule(
        admin(),
        main(),
        world.alpha.checks.fridgeCheck.id,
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
          scheduledTimes: ["23:59"],
          targets: [{ targetId: world.alpha.targets.fridge.id }],
        },
      );
      expect(await upcomingCountOf(id)).toBeGreaterThan(0);
      return id;
    }

    async function activeScheduleIdsOf(checkId: string) {
      const rows = await db
        .select({
          id: checkSchedules.id,
          archivedAt: checkSchedules.archivedAt,
        })
        .from(checkSchedules)
        .where(eq(checkSchedules.checkId, checkId));
      return rows.filter((row) => row.archivedAt === null).map((row) => row.id);
    }

    /** Checks that already opened stay as history, so only ones not yet open count. */
    async function upcomingCountOf(checkScheduleId: string) {
      const rows = await db
        .select({ id: checkOccurrences.id })
        .from(checkOccurrences)
        .where(
          and(
            eq(checkOccurrences.checkScheduleId, checkScheduleId),
            gt(checkOccurrences.availableAt, currentInstant()),
          ),
        );
      return rows.length;
    }

    it("archives a check together with its schedules and their upcoming checks", async () => {
      const scheduled = await scheduleFridgeCheck();

      const archived = await deleteCheck(
        admin(),
        main(),
        world.alpha.checks.fridgeCheck.id,
      );

      expect(archived.status).toBe(204);
      expect(
        await activeScheduleIdsOf(world.alpha.checks.fridgeCheck.id),
      ).toEqual([]);
      expect(await upcomingCountOf(scheduled)).toBe(0);
    });

    it("retires every schedule when a check switches to logging when needed", async () => {
      const scheduled = await scheduleFridgeCheck();

      const response = await saveFridgeCheck({ onDemand: true, schedules: [] });

      expect(response.status).toBe(200);
      expect(
        checkResponseSchema.parse(await response.json()).check.onDemand,
      ).toBe(true);
      expect(
        await activeScheduleIdsOf(world.alpha.checks.fridgeCheck.id),
      ).toEqual([]);
      expect(await upcomingCountOf(scheduled)).toBe(0);
      expect(await activeScheduleIdsOf(world.alpha.checks.cleaning.id)).toEqual(
        [world.alpha.schedules.cleaning.id],
      );
    });
  });
});
