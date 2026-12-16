import {
  changedParameterFieldIds,
  checkScheduleTargets,
  formDefinitionSchema,
  itemLimitsSchema,
  scheduledTimeSchema,
  TARGET_KIND,
  CHECK_SCHEDULE_COMPLETION_OPENS_BEFORE_DEFAULT_MINUTES,
  TARGET_NAME_MAX_LENGTH,
  CHECK_NAME_MAX_LENGTH,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  SEED_CATALOGS,
  SEED_CHECK_NAMES,
  SEED_CHECKS,
  SEED_ON_DEMAND,
  SEED_TARGETS,
  SEED_VARIANT,
  seedStaffEmail,
} from "./catalog.js";

const targetsByKey = new Map(
  SEED_TARGETS.map((target) => [target.key, target]),
);
const checksByKey = new Map(SEED_CHECKS.map((check) => [check.key, check]));
const catalogs = Object.entries(SEED_CATALOGS);

describe("seed catalog", () => {
  it.each(catalogs)(
    "%s publishes only definitions the check builder would accept",
    (_, catalog) => {
      for (const check of catalog.checks) {
        expect(check.name.length).toBeLessThanOrEqual(CHECK_NAME_MAX_LENGTH);
        for (const version of check.versions) {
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
      for (const check of catalog.checks) {
        for (let index = 1; index < check.versions.length; index += 1) {
          expect(
            changedParameterFieldIds(
              check.versions[index - 1].definition,
              check.versions[index].definition,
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

  it.each(catalogs)(
    "%s schedules schedules the app would accept",
    (_, catalog) => {
      const checks = new Map(catalog.checks.map((check) => [check.key, check]));
      expect(checks.size).toBe(catalog.checks.length);
      expect(new Set(catalog.checks.map((check) => check.name)).size).toBe(
        catalog.checks.length,
      );
      for (const schedule of catalog.schedules) {
        const check = checks.get(schedule.check);
        expect(schedule.targets.length).toBeGreaterThan(0);
        expect(check?.onDemand).toBe(false);
        expect(
          checkScheduleTargets(check!.appliesTo, schedule.targets.length),
        ).toBeNull();
        for (const key of schedule.targets)
          expect(targetsByKey.has(key)).toBe(true);
        for (const time of schedule.times) {
          expect(scheduledTimeSchema.safeParse(time).success).toBe(true);
        }
      }
    },
  );

  it("logs on-demand entries only for on-demand checks and existing items", () => {
    for (const plan of SEED_ON_DEMAND) {
      const check = checksByKey.get(plan.check);
      expect(check?.onDemand).toBe(true);
      expect(
        checkScheduleTargets(check!.appliesTo, plan.targets.length),
      ).toBeNull();
      for (const key of plan.targets) expect(targetsByKey.has(key)).toBe(true);
    }
  });

  it("seeds the no-windows variant without windows and a temperature-only check", () => {
    const catalog = SEED_CATALOGS[SEED_VARIANT.NO_WINDOWS];
    expect(catalog.completionOpensBeforeMinutes).toBe(
      CHECK_SCHEDULE_COMPLETION_OPENS_BEFORE_DEFAULT_MINUTES,
    );
    expect(catalog.completionDueAfterMinutes).toBeNull();

    const temperature = catalog.checks.find(
      (check) => check.key === "temperature",
    )!;
    expect(temperature.versions).toHaveLength(1);
    expect(
      temperature.versions[0].definition.fields.map((field) => field.type),
    ).toEqual(["measurement"]);

    const scheduled = catalog.schedules.flatMap((schedule) =>
      schedule.targets.map((key) => `${schedule.check}|${key}`),
    );
    const temperatureRooms = catalog.schedules
      .filter(
        (schedule) =>
          schedule.check === "temperature" || schedule.check === "storage",
      )
      .flatMap((schedule) => schedule.targets);
    expect(new Set(scheduled).size).toBe(scheduled.length);
    expect(new Set(temperatureRooms).size).toBe(temperatureRooms.length);
  });

  it("resets the checks of every variant", () => {
    for (const catalog of Object.values(SEED_CATALOGS)) {
      for (const check of catalog.checks)
        expect(SEED_CHECK_NAMES).toContain(check.name);
    }
  });

  it("mints staff emails unique per organization", () => {
    expect(seedStaffEmail("ivan", "9a90ec90-0000")).not.toBe(
      seedStaffEmail("ivan", "1b2c3d4e-0000"),
    );
  });
});
