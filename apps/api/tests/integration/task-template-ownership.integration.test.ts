import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { forms } from "../../src/core/db/schema/index.js";
import {
  getCheck,
  listChecks,
  postCheck,
  saveCheck,
  scheduleInputs,
} from "./harness/checks.js";
import {
  FRIDGE_CHECK_DEFINITION,
  seedTwoTenants,
  type SeededOrg,
  type TwoTenantWorld,
} from "./harness/fixtures.js";
import { apiRequest, asAdmin } from "./harness/request.js";

/**
 * A schedule may only belong to its organisation's active forms and use its own
 * location's equipment & areas.
 */
describe("Task template form and target ownership", () => {
  let world: TwoTenantWorld;

  beforeEach(async () => {
    world = await seedTwoTenants(db);
  });

  function schedule(org: SeededOrg, overrides: Record<string, unknown> = {}) {
    return {
      weekdays: ["monday" as const],
      scheduledTimes: ["08:00"],
      targets: [{ targetId: org.targets.fridge.id }],
      ...overrides,
    };
  }

  /** Adds one schedule to a check at a location, keeping the ones it has there. */
  async function addSchedule(
    locationId: string,
    formId: string,
    added: ReturnType<typeof schedule>,
  ) {
    const current = await getCheck(asAdmin(world.alpha), locationId, formId);
    return saveCheck(asAdmin(world.alpha), locationId, formId, {
      schedules: [...scheduleInputs(current), added],
    });
  }

  function changeTemperatureSchedule(overrides: Record<string, unknown>) {
    return saveCheck(
      asAdmin(world.alpha),
      world.alpha.locations.main.id,
      world.alpha.forms.fridgeCheck.id,
      {
        schedules: [
          schedule(world.alpha, {
            id: world.alpha.templates.temperature.id,
            ...overrides,
          }),
        ],
      },
    );
  }

  it("creates a template with its targets", async () => {
    const response = await addSchedule(
      world.alpha.locations.main.id,
      world.alpha.forms.fridgeCheck.id,
      schedule(world.alpha),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      schedules: { id: string }[];
    };
    const created = body.schedules.find(
      (item) => item.id !== world.alpha.templates.temperature.id,
    );
    expect(created).toMatchObject({
      formId: world.alpha.forms.fridgeCheck.id,
      formName: "Fridge check",
      formCategory: "temperature",
      targets: [
        {
          targetId: world.alpha.targets.fridge.id,
          targetName: "Fridge 1",
        },
      ],
    });
  });

  it("lists templates with their targets", async () => {
    const { items } = await listChecks(
      asAdmin(world.alpha),
      world.alpha.locations.main.id,
    );

    const schedules = items.flatMap((item) => item.schedules);
    const fridgeRound = schedules.find(
      (item) => item.id === world.alpha.templates.temperature.id,
    );
    expect(fridgeRound?.targets.map((target) => target.targetName)).toEqual([
      "Fridge 1",
    ]);
    expect(
      schedules.find((item) => item.id === world.alpha.templates.cleaning.id)
        ?.targets,
    ).toEqual([]);
  });

  it("rejects a target from another location in the same org", async () => {
    const response = await postCheck(
      asAdmin(world.alpha),
      world.alpha.locations.annex.id,
      { schedules: [schedule(world.alpha)] },
    );

    expect(response.status).toBe(404);
    const body = (await response.json()) as { message: string };
    expect(body.message).toBe("Equipment or area not found");
    expect(body.message).not.toContain(world.alpha.targets.fridge.id);
  });

  it("rejects a target from another organization", async () => {
    const response = await addSchedule(
      world.alpha.locations.main.id,
      world.alpha.forms.fridgeCheck.id,
      schedule(world.alpha, {
        targets: [{ targetId: world.beta.targets.fridge.id }],
      }),
    );

    expect(response.status).toBe(404);
  });

  it("rejects a form from another organization", async () => {
    const response = await apiRequest(
      `/locations/${world.alpha.locations.main.id}/checks/${world.beta.forms.fridgeCheck.id}`,
      {
        method: "PUT",
        actor: asAdmin(world.alpha),
        body: JSON.stringify({
          name: "Fridge check",
          category: "temperature",
          appliesTo: "per_item",
          onDemand: false,
          definition: FRIDGE_CHECK_DEFINITION,
          schedules: [schedule(world.alpha)],
          base: { updatedAt: new Date().toISOString(), schedules: [] },
        }),
      },
    );

    expect(response.status).toBe(404);
    expect(((await response.json()) as { message: string }).message).toBe(
      "Form not found",
    );
  });

  it("rejects an archived form", async () => {
    const current = await getCheck(
      asAdmin(world.alpha),
      world.alpha.locations.main.id,
      world.alpha.forms.cleaning.id,
    );
    await db
      .update(forms)
      .set({ archivedAt: new Date() })
      .where(eq(forms.id, world.alpha.forms.cleaning.id));

    const response = await apiRequest(
      `/locations/${world.alpha.locations.main.id}/checks/${world.alpha.forms.cleaning.id}`,
      {
        method: "PUT",
        actor: asAdmin(world.alpha),
        body: JSON.stringify({
          name: current.form.name,
          category: current.form.category,
          appliesTo: current.form.appliesTo,
          onDemand: false,
          definition: current.form.latestVersion.definition,
          schedules: [schedule(world.alpha, { targets: [] })],
          base: { updatedAt: current.form.updatedAt, schedules: [] },
        }),
      },
    );

    expect(response.status).toBe(404);
  });

  it("rejects updating a template to use a target from another organization", async () => {
    const response = await changeTemperatureSchedule({
      targets: [{ targetId: world.beta.targets.fridge.id }],
    });

    expect(response.status).toBe(404);
  });

  it("replaces a template's targets on update", async () => {
    const created = await apiRequest(
      `/locations/${world.alpha.locations.main.id}/targets`,
      {
        method: "POST",
        actor: asAdmin(world.alpha),
        body: JSON.stringify({ name: "Dairy fridge", kind: "equipment" }),
      },
    );
    const dairyFridge = (await created.json()) as { id: string };

    const response = await changeTemperatureSchedule({
      targets: [{ targetId: dairyFridge.id }],
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      schedules: { targets: { targetId: string }[] }[];
    };
    expect(body.schedules[0]?.targets.map((target) => target.targetId)).toEqual(
      [dairyFridge.id],
    );
  });

  it("needs at least one item for a per-item form, of any kind", async () => {
    const empty = await changeTemperatureSchedule({ targets: [] });
    expect(empty.status).toBe(400);

    const created = await apiRequest(
      `/locations/${world.alpha.locations.main.id}/targets`,
      {
        method: "POST",
        actor: asAdmin(world.alpha),
        body: JSON.stringify({ name: "Kitchen", kind: "area" }),
      },
    );
    const kitchen = (await created.json()) as { id: string };

    const withArea = await addSchedule(
      world.alpha.locations.main.id,
      world.alpha.forms.fridgeCheck.id,
      schedule(world.alpha, { targets: [{ targetId: kitchen.id }] }),
    );
    expect(withArea.status).toBe(200);
  });
});
