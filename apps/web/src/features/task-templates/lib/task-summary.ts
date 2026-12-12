import { FORM_APPLIES_TO, type FormAppliesTo } from "@haccp/shared";

/** One check per target at each time; a whole-location form is one check per time. */
export function checksPerDay(
  schedule: { scheduledTimes: readonly string[]; targets: readonly unknown[] },
  appliesTo: FormAppliesTo | null,
): number {
  const perTime =
    appliesTo === FORM_APPLIES_TO.LOCATION || schedule.targets.length === 0
      ? 1
      : schedule.targets.length;
  return schedule.scheduledTimes.length * perTime;
}
