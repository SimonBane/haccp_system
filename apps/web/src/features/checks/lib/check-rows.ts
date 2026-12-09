import type { FormListItem, TaskTemplateResponse } from "@haccp/shared";

export type CheckMode = "on_demand" | "scheduled" | "unscheduled";

/** A check is its form plus the schedules it has at the active location. */
export type CheckRow = {
  form: FormListItem;
  schedules: TaskTemplateResponse[];
  /** Schedules at the other locations, which this location's list does not hold. */
  elsewhereCount: number;
  mode: CheckMode;
};

export function checkMode(
  form: Pick<FormListItem, "onDemand">,
  scheduleCount: number,
): CheckMode {
  if (form.onDemand) return "on_demand";
  return scheduleCount > 0 ? "scheduled" : "unscheduled";
}

/** Joins the org's forms with this location's schedules in one pass over each list. */
export function toCheckRows(
  forms: readonly FormListItem[],
  schedules: readonly TaskTemplateResponse[],
): CheckRow[] {
  const byForm = new Map<string, TaskTemplateResponse[]>();
  for (const schedule of schedules) {
    const list = byForm.get(schedule.formId) ?? [];
    list.push(schedule);
    byForm.set(schedule.formId, list);
  }

  return forms.map((form) => {
    const own = byForm.get(form.id) ?? [];
    return {
      form,
      schedules: own,
      elsewhereCount: Math.max(0, form.templateCount - own.length),
      mode: checkMode(form, own.length),
    };
  });
}
