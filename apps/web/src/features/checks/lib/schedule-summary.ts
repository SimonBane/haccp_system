import { CHECK_APPLIES_TO, type CheckAppliesTo } from "@haccp/shared";

/** One check per target at each time; a whole-location form is one check per time. */
export function checksPerDay(
  schedule: { scheduledTimes: readonly string[]; targets: readonly unknown[] },
  appliesTo: CheckAppliesTo | null,
): number {
  const perTime =
    appliesTo === CHECK_APPLIES_TO.LOCATION || schedule.targets.length === 0
      ? 1
      : schedule.targets.length;
  return schedule.scheduledTimes.length * perTime;
}
