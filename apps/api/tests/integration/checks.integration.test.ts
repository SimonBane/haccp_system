import {
  API_ERROR_CODE,
  checkListResponseSchema,
  checkResponseSchema,
  formResponseSchema,
  taskTemplateListResponseSchema,
  type CheckBase,
  type FormDefinition,
} from "@haccp/shared";
import { randomUUID } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  forms,
  taskOccurrences,
  taskTemplates,
} from "../../src/core/db/schema/index.js";
import {
  CLEANING_DEFINITION,
  FRIDGE_CHECK_DEFINITION,
  seedTwoTenants,
  type TwoTenantWorld,
} from "./harness/fixtures.js";
import { apiRequest, asAdmin, asEmployee } from "./harness/request.js";

const EVERY_DAY = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

describe("checks: one save for a check and its schedules (HTTP)", () => {
  let world: TwoTenantWorld;

  beforeEach(async () => {
    world = await seedTwoTenants(db);
  });

  const checksPath = (locationId: string) => `/locations/${locationId}/checks`;
  const mainChecks = () => checksPath(world.alpha.locations.main.id);

  function send(method: string, body: unknown) {
    return { method, actor: asAdmin(world.alpha), body: JSON.stringify(body) };
  }

  function schedule(overrides: Record<string, unknown> = {}) {
    return {
      weekdays: EVERY_DAY,
      scheduledTimes: ["08:00"],
      targets: [],
      ...overrides,
    };
  }

  async function baseOf(
    formId: string,
    locationId: string,
  ): Promise<CheckBase> {
    const form = formResponseSchema.parse(
      await (
        await apiRequest(`/forms/${formId}`, {
          actor: asAdmin(world.alpha),
        })
      ).json(),
    );
    const templates = taskTemplateListResponseSchema.parse(
      await (
        await apiRequest(`/locations/${locationId}/task-templates`, {
          actor: asAdmin(world.alpha),
        })
      ).json(),
    );
    return {
      updatedAt: form.updatedAt,
      schedules: templates.items
        .filter((item) => item.formId === formId)
        .map(({ id, updatedAt }) => ({ id, updatedAt })),
    };
  }

  async function activeTemplates(formId: string) {
    return db
      .select({ id: taskTemplates.id, locationId: taskTemplates.locationId })
      .from(taskTemplates)
      .where(
        and(eq(taskTemplates.formId, formId), isNull(taskTemplates.archivedAt)),
      );
  }

  async function upcomingCount(templateId: string): Promise<number> {
    const rows = await db
      .select({ id: taskOccurrences.id })
      .from(taskOccurrences)
      .where(
        and(
          eq(taskOccurrences.taskTemplateId, templateId),
          gt(taskOccurrences.availableAt, new Date()),
        ),
      );
    return rows.length;
  }

  const fridgeCheck = (
    definition: FormDefinition = FRIDGE_CHECK_DEFINITION,
  ) => ({
    name: "Fridge check",
    category: "temperature",
    appliesTo: "per_item",
    onDemand: false,
    definition,
  });

  describe("creating", () => {
    it("creates the form, its first version and this location's schedules together", async () => {
      const response = await apiRequest(
        mainChecks(),
        send("POST", {
          name: "Freezer check",
          category: "temperature",
          appliesTo: "per_item",
          definition: FRIDGE_CHECK_DEFINITION,
          schedules: [
            schedule({
              scheduledTimes: ["23:45"],
              targets: [{ targetId: world.alpha.targets.fridge.id }],
            }),
            schedule({
              weekdays: ["monday"],
              scheduledTimes: ["23:30", "23:15"],
              targets: [{ targetId: world.alpha.targets.fridge.id }],
              completionOpensBeforeMinutes: 30,
              completionDueAfterMinutes: 60,
            }),
          ],
        }),
      );

      expect(response.status).toBe(201);
      const body = checkResponseSchema.parse(await response.json());
      expect(body.form).toMatchObject({
        name: "Freezer check",
        latestVersion: { version: 1 },
      });
      expect(body.schedules).toHaveLength(2);
      expect(body.schedules[1]).toMatchObject({
        locationId: world.alpha.locations.main.id,
        formId: body.form.id,
        scheduledTimes: ["23:15", "23:30"],
        targets: [{ targetId: world.alpha.targets.fridge.id }],
        completionOpensBeforeMinutes: 30,
        completionDueAfterMinutes: 60,
      });
      expect(await upcomingCount(body.schedules[0].id)).toBeGreaterThan(0);
    });

    it("saves nothing when one schedule is refused, and says which", async () => {
      const response = await apiRequest(
        mainChecks(),
        send("POST", {
          name: "Freezer check",
          category: "temperature",
          appliesTo: "per_item",
          definition: FRIDGE_CHECK_DEFINITION,
          schedules: [
            schedule({
              targets: [{ targetId: world.alpha.targets.fridge.id }],
            }),
            schedule({ targets: [] }),
          ],
        }),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        details: { scheduleIndex: 1 },
      });
      const created = await db
        .select({ id: forms.id })
        .from(forms)
        .where(eq(forms.name, "Freezer check"));
      expect(created).toEqual([]);
    });

    it("refuses another location's item", async () => {
      const response = await apiRequest(
        checksPath(world.alpha.locations.annex.id),
        send("POST", {
          name: "Freezer check",
          category: "temperature",
          appliesTo: "per_item",
          definition: FRIDGE_CHECK_DEFINITION,
          schedules: [
            schedule({
              targets: [{ targetId: world.alpha.targets.fridge.id }],
            }),
          ],
        }),
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        details: { scheduleIndex: 0 },
      });
    });

    it("refuses schedules on a check logged when needed", async () => {
      const response = await apiRequest(
        mainChecks(),
        send("POST", {
          name: "Delivery check",
          category: "temperature",
          appliesTo: "location",
          onDemand: true,
          definition: CLEANING_DEFINITION,
          schedules: [schedule()],
        }),
      );

      expect(response.status).toBe(400);
    });

    it("keeps form names unique", async () => {
      const response = await apiRequest(
        mainChecks(),
        send("POST", { ...fridgeCheck(), schedules: [] }),
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: API_ERROR_CODE.FORM_NAME_EXISTS,
      });
    });

    it("is for admins only", async () => {
      const response = await apiRequest(mainChecks(), {
        method: "POST",
        actor: asEmployee(world.alpha),
        body: JSON.stringify({
          ...fridgeCheck(),
          name: "Other",
          schedules: [],
        }),
      });

      expect(response.status).toBe(403);
    });
  });

  describe("saving", () => {
    const formId = () => world.alpha.forms.fridgeCheck.id;
    const savePath = () => `${mainChecks()}/${formId()}`;
    const existingId = () => world.alpha.templates.temperature.id;

    it("edits, adds and stops schedules at once, without a new version when the fields are unchanged", async () => {
      const base = await baseOf(formId(), world.alpha.locations.main.id);
      expect(base.schedules).toHaveLength(1);

      const response = await apiRequest(
        savePath(),
        send("PUT", {
          ...fridgeCheck(),
          base,
          schedules: [
            schedule({
              scheduledTimes: ["23:00"],
              targets: [{ targetId: world.alpha.targets.fridge.id }],
            }),
          ],
        }),
      );

      expect(response.status).toBe(200);
      const body = checkResponseSchema.parse(await response.json());
      expect(body.form.latestVersion.version).toBe(1);
      expect(body.schedules).toHaveLength(1);
      expect(body.schedules[0].id).not.toBe(existingId());
      expect(await activeTemplates(formId())).toEqual([
        {
          id: body.schedules[0].id,
          locationId: world.alpha.locations.main.id,
        },
      ]);
      expect(await upcomingCount(existingId())).toBe(0);

      const edited = await apiRequest(
        savePath(),
        send("PUT", {
          ...fridgeCheck(),
          base: await baseOf(formId(), world.alpha.locations.main.id),
          schedules: [
            schedule({
              id: body.schedules[0].id,
              scheduledTimes: ["23:30"],
              targets: [{ targetId: world.alpha.targets.fridge.id }],
            }),
          ],
        }),
      );

      expect(edited.status).toBe(200);
      const after = checkResponseSchema.parse(await edited.json());
      expect(after.schedules).toEqual([
        expect.objectContaining({
          id: body.schedules[0].id,
          scheduledTimes: ["23:30"],
        }),
      ]);
    });

    it("publishes a version only when the fields changed", async () => {
      const definition: FormDefinition = {
        ...FRIDGE_CHECK_DEFINITION,
        fields: [
          ...FRIDGE_CHECK_DEFINITION.fields,
          {
            id: "door",
            type: "checkbox",
            label: "Door closed",
            required: false,
          },
        ],
      };

      const response = await apiRequest(
        savePath(),
        send("PUT", {
          ...fridgeCheck(definition),
          name: "Fridge temperatures",
          base: await baseOf(formId(), world.alpha.locations.main.id),
          schedules: [
            schedule({
              id: existingId(),
              targets: [{ targetId: world.alpha.targets.fridge.id }],
            }),
          ],
        }),
      );

      expect(response.status).toBe(200);
      const body = checkResponseSchema.parse(await response.json());
      expect(body.form).toMatchObject({
        name: "Fridge temperatures",
        latestVersion: { version: 2 },
      });
      const upcoming = await db
        .select({ title: taskOccurrences.title })
        .from(taskOccurrences)
        .where(
          and(
            eq(taskOccurrences.taskTemplateId, existingId()),
            eq(taskOccurrences.formVersionId, body.form.latestVersion.id),
          ),
        );
      expect(upcoming.length).toBeGreaterThan(0);
      expect(upcoming.every((row) => row.title === "Fridge temperatures")).toBe(
        true,
      );
    });

    it("refuses a save over a schedule someone else added meanwhile, and changes nothing", async () => {
      const base = await baseOf(formId(), world.alpha.locations.main.id);
      const other = await apiRequest(
        `/locations/${world.alpha.locations.main.id}/task-templates`,
        send("POST", {
          formId: formId(),
          ...schedule({
            targets: [{ targetId: world.alpha.targets.fridge.id }],
          }),
        }),
      );
      expect(other.status).toBe(201);

      const response = await apiRequest(
        savePath(),
        send("PUT", { ...fridgeCheck(), name: "Renamed", base, schedules: [] }),
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: API_ERROR_CODE.CHECK_CHANGED,
      });
      expect(await activeTemplates(formId())).toHaveLength(2);
    });

    it("refuses a save over a check someone else saved meanwhile", async () => {
      const base = await baseOf(formId(), world.alpha.locations.main.id);
      const renamed = await apiRequest(
        `/forms/${formId()}`,
        send("PATCH", {
          name: "Renamed elsewhere",
          category: "temperature",
          appliesTo: "per_item",
        }),
      );
      expect(renamed.status).toBe(200);

      const response = await apiRequest(
        savePath(),
        send("PUT", {
          ...fridgeCheck(),
          base,
          schedules: base.schedules.map(({ id }) =>
            schedule({
              id,
              targets: [{ targetId: world.alpha.targets.fridge.id }],
            }),
          ),
        }),
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: API_ERROR_CODE.CHECK_CHANGED,
      });
    });

    it("refuses another check's schedule", async () => {
      const response = await apiRequest(
        savePath(),
        send("PUT", {
          ...fridgeCheck(),
          base: await baseOf(formId(), world.alpha.locations.main.id),
          schedules: [
            schedule({
              id: world.alpha.templates.cleaning.id,
              targets: [{ targetId: world.alpha.targets.fridge.id }],
            }),
          ],
        }),
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        details: { scheduleIndex: 0 },
      });
    });

    it("going on-demand stops the check's schedules at every location", async () => {
      const annex = world.alpha.locations.annex.id;
      const cleaning = world.alpha.forms.cleaning.id;
      const cleaningCheck = {
        name: "Cleaning",
        category: "cleaning",
        appliesTo: "location",
        definition: CLEANING_DEFINITION,
      };
      const atAnnex = await apiRequest(
        `${checksPath(annex)}/${cleaning}`,
        send("PUT", {
          ...cleaningCheck,
          onDemand: false,
          base: await baseOf(cleaning, annex),
          schedules: [schedule()],
        }),
      );
      expect(atAnnex.status).toBe(200);
      expect(await activeTemplates(cleaning)).toHaveLength(2);

      const response = await apiRequest(
        `${mainChecks()}/${cleaning}`,
        send("PUT", {
          ...cleaningCheck,
          onDemand: true,
          base: await baseOf(cleaning, world.alpha.locations.main.id),
          schedules: [],
        }),
      );

      expect(response.status).toBe(200);
      const body = checkResponseSchema.parse(await response.json());
      expect(body.form.onDemand).toBe(true);
      expect(body.schedules).toEqual([]);
      expect(await activeTemplates(cleaning)).toEqual([]);
    });

    it("refuses what it applies to when another location's schedules would no longer fit, and changes nothing", async () => {
      const annex = world.alpha.locations.annex.id;
      const annexTarget = await apiRequest(
        `/locations/${annex}/targets`,
        send("POST", { name: "Annex fridge", kind: "equipment" }),
      );
      const { id: annexFridge } = (await annexTarget.json()) as { id: string };
      const atAnnex = await apiRequest(
        `${checksPath(annex)}/${formId()}`,
        send("PUT", {
          ...fridgeCheck(),
          base: await baseOf(formId(), annex),
          schedules: [schedule({ targets: [{ targetId: annexFridge }] })],
        }),
      );
      expect(atAnnex.status).toBe(200);

      const response = await apiRequest(
        savePath(),
        send("PUT", {
          ...fridgeCheck(),
          appliesTo: "location",
          base: await baseOf(formId(), world.alpha.locations.main.id),
          schedules: [schedule({ id: existingId() })],
        }),
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: API_ERROR_CODE.FORM_APPLIES_TO_IN_USE,
      });
      const [form] = await db
        .select({ appliesTo: forms.appliesTo })
        .from(forms)
        .where(eq(forms.id, formId()));
      expect(form?.appliesTo).toBe("per_item");
      expect(await activeTemplates(formId())).toHaveLength(2);
    });

    it("cannot reach another organisation's check", async () => {
      const response = await apiRequest(
        `${mainChecks()}/${world.beta.forms.fridgeCheck.id}`,
        send("PUT", {
          ...fridgeCheck(),
          base: { updatedAt: new Date().toISOString(), schedules: [] },
          schedules: [],
        }),
      );

      expect(response.status).toBe(404);
    });
  });

  describe("reading and deleting", () => {
    async function list(locationId: string) {
      const response = await apiRequest(checksPath(locationId), {
        actor: asAdmin(world.alpha),
      });
      expect(response.status).toBe(200);
      return checkListResponseSchema.parse(await response.json());
    }

    it("lists each check with its schedules at this location", async () => {
      const { items } = await list(world.alpha.locations.main.id);

      const fridge = items.find(
        (item) => item.form.id === world.alpha.forms.fridgeCheck.id,
      );
      expect(fridge?.schedules.map((schedule) => schedule.id)).toEqual([
        world.alpha.templates.temperature.id,
      ]);
      expect(fridge?.schedules[0]?.targets).toEqual([
        {
          targetId: world.alpha.targets.fridge.id,
          targetName: world.alpha.targets.fridge.name,
        },
      ]);
      expect(items.map((item) => item.form.id)).not.toContain(
        world.beta.forms.fridgeCheck.id,
      );
    });

    it("lists a check without the schedules it has elsewhere", async () => {
      const { items } = await list(world.alpha.locations.annex.id);

      const fridge = items.find(
        (item) => item.form.id === world.alpha.forms.fridgeCheck.id,
      );
      expect(fridge?.schedules).toEqual([]);
    });

    it("returns one check with its schedules", async () => {
      const response = await apiRequest(
        `${mainChecks()}/${world.alpha.forms.fridgeCheck.id}`,
        { actor: asAdmin(world.alpha) },
      );

      expect(response.status).toBe(200);
      const check = checkResponseSchema.parse(await response.json());
      expect(check.form.id).toBe(world.alpha.forms.fridgeCheck.id);
      expect(check.schedules.map((schedule) => schedule.id)).toEqual([
        world.alpha.templates.temperature.id,
      ]);
    });

    it("answers 404 for a check that does not exist or is another organisation's", async () => {
      for (const id of [randomUUID(), world.beta.forms.fridgeCheck.id]) {
        const response = await apiRequest(`${mainChecks()}/${id}`, {
          actor: asAdmin(world.alpha),
        });
        expect(response.status).toBe(404);
      }
    });

    it("deletes a check: it leaves the list and its schedules stop", async () => {
      const id = world.alpha.forms.cleaning.id;

      const response = await apiRequest(`${mainChecks()}/${id}`, {
        method: "DELETE",
        actor: asAdmin(world.alpha),
      });

      expect(response.status).toBe(204);
      const { items } = await list(world.alpha.locations.main.id);
      expect(items.map((item) => item.form.id)).not.toContain(id);
      const active = await db
        .select({ id: taskTemplates.id })
        .from(taskTemplates)
        .where(
          and(eq(taskTemplates.formId, id), isNull(taskTemplates.archivedAt)),
        );
      expect(active).toEqual([]);
    });

    it("answers 404 when deleting a check that does not exist", async () => {
      const response = await apiRequest(`${mainChecks()}/${randomUUID()}`, {
        method: "DELETE",
        actor: asAdmin(world.alpha),
      });

      expect(response.status).toBe(404);
    });

    it("refuses an employee", async () => {
      const response = await apiRequest(mainChecks(), {
        actor: asEmployee(world.alpha),
      });

      expect(response.status).toBe(403);
    });
  });
});
