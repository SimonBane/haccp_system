import {
  changedParameterFieldIds,
  checkTemplateTargets,
  formDefinitionSchema,
  itemLimitsSchema,
  scheduledTimeSchema,
  TARGET_KIND,
  TASK_TEMPLATE_COMPLETION_OPENS_BEFORE_DEFAULT_MINUTES,
  TARGET_NAME_MAX_LENGTH,
  FORM_NAME_MAX_LENGTH,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  SEED_CATALOGS,
  SEED_FORM_NAMES,
  SEED_FORMS,
  SEED_ON_DEMAND,
  SEED_TARGETS,
  SEED_VARIANT,
  seedStaffEmail,
} from "./catalog.js";

const targetsByKey = new Map(
  SEED_TARGETS.map((target) => [target.key, target]),
);
const formsByKey = new Map(SEED_FORMS.map((form) => [form.key, form]));
const catalogs = Object.entries(SEED_CATALOGS);

describe("seed catalog", () => {
  it.each(catalogs)(
    "%s publishes only definitions the form builder would accept",
    (_, catalog) => {
      for (const form of catalog.forms) {
        expect(form.name.length).toBeLessThanOrEqual(FORM_NAME_MAX_LENGTH);
        for (const version of form.versions) {
          expect(
            formDefinitionSchema.safeParse(version.definition).success,
          ).toBe(true);
        }
      }
    },
  );

  it.each(catalogs)(
    "%s keeps each measurement's parameter across versions",
    (_, catalog) => {
      for (const form of catalog.forms) {
        for (let index = 1; index < form.versions.length; index += 1) {
          expect(
            changedParameterFieldIds(
              form.versions[index - 1]!.definition,
              form.versions[index]!.definition,
            ),
          ).toEqual([]);
        }
      }
    },
  );

  it("builds a valid item tree", () => {
    expect(targetsByKey.size).toBe(SEED_TARGETS.length);
    const scoped = new Set<string>();

    for (const target of SEED_TARGETS) {
      expect(target.name.length).toBeLessThanOrEqual(TARGET_NAME_MAX_LENGTH);
      const parent = target.parent
        ? targetsByKey.get(target.parent)
        : undefined;
      if (target.parent) expect(parent?.kind).toBe(TARGET_KIND.AREA);
      if (target.kind === TARGET_KIND.COMPONENT) {
        expect(parent).toBeDefined();
        expect(target.limits).toBeUndefined();
      }
      if (target.limits) {
        expect(itemLimitsSchema.safeParse(target.limits).success).toBe(true);
      }
      const scope =
        target.kind === TARGET_KIND.COMPONENT
          ? `${target.parent}|${target.name}`
          : target.name;
      expect(scoped.has(scope)).toBe(false);
      scoped.add(scope);
    }
  });

  it.each(catalogs)("%s schedules tasks the app would accept", (_, catalog) => {
    const forms = new Map(catalog.forms.map((form) => [form.key, form]));
    expect(forms.size).toBe(catalog.forms.length);
    expect(new Set(catalog.forms.map((form) => form.name)).size).toBe(
      catalog.forms.length,
    );
    for (const template of catalog.templates) {
      const form = forms.get(template.form);
      expect(template.targets.length).toBeGreaterThan(0);
      expect(form?.onDemand).toBe(false);
      expect(
        checkTemplateTargets(form!.appliesTo, template.targets.length),
      ).toBeNull();
      for (const key of template.targets)
        expect(targetsByKey.has(key)).toBe(true);
      for (const time of template.times) {
        expect(scheduledTimeSchema.safeParse(time).success).toBe(true);
      }
    }
  });

  it("logs on-demand entries only for on-demand forms and existing items", () => {
    for (const plan of SEED_ON_DEMAND) {
      const form = formsByKey.get(plan.form);
      expect(form?.onDemand).toBe(true);
      expect(
        checkTemplateTargets(form!.appliesTo, plan.targets.length),
      ).toBeNull();
      for (const key of plan.targets) expect(targetsByKey.has(key)).toBe(true);
    }
  });

  it("seeds the no-windows variant without windows and a temperature-only form", () => {
    const catalog = SEED_CATALOGS[SEED_VARIANT.NO_WINDOWS];
    expect(catalog.completionOpensBeforeMinutes).toBe(
      TASK_TEMPLATE_COMPLETION_OPENS_BEFORE_DEFAULT_MINUTES,
    );
    expect(catalog.completionDueAfterMinutes).toBeNull();

    const temperature = catalog.forms.find(
      (form) => form.key === "temperature",
    )!;
    expect(temperature.versions).toHaveLength(1);
    expect(
      temperature.versions[0]!.definition.fields.map((field) => field.type),
    ).toEqual(["measurement"]);

    const scheduled = catalog.templates.flatMap((template) =>
      template.targets.map((key) => `${template.form}|${key}`),
    );
    const temperatureRooms = catalog.templates
      .filter(
        (template) =>
          template.form === "temperature" || template.form === "storage",
      )
      .flatMap((template) => template.targets);
    expect(new Set(scheduled).size).toBe(scheduled.length);
    expect(new Set(temperatureRooms).size).toBe(temperatureRooms.length);
  });

  it("resets the forms of every variant", () => {
    for (const catalog of Object.values(SEED_CATALOGS)) {
      for (const form of catalog.forms)
        expect(SEED_FORM_NAMES).toContain(form.name);
    }
  });

  it("mints staff emails unique per organization", () => {
    expect(seedStaffEmail("ivan", "9a90ec90-0000")).not.toBe(
      seedStaffEmail("ivan", "1b2c3d4e-0000"),
    );
  });
});
