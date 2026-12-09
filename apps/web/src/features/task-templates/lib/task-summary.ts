import { FORM_APPLIES_TO, type FormAppliesTo } from "@haccp/shared";
import type { useTranslations } from "next-intl";
import { summarizeTargetNames } from "@/features/task-templates/lib/format-targets";

type TasksTranslations = ReturnType<typeof useTranslations<"TasksPage">>;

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

export function targetsText(
  targetNames: readonly string[],
  appliesTo: FormAppliesTo | null,
  t: TasksTranslations,
): { names: string; count: string } {
  if (appliesTo === FORM_APPLIES_TO.LOCATION || targetNames.length === 0) {
    return { names: t("wholeLocation"), count: t("oncePerTime") };
  }
  return {
    names:
      summarizeTargetNames(targetNames, (count) =>
        t("moreTargets", { count }),
      ) ?? "",
    count: t("itemCount", { count: targetNames.length }),
  };
}
