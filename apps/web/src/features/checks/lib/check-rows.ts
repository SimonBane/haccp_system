import type {
  CheckResponse,
  FormResponse,
  TaskTemplateResponse,
} from "@haccp/shared";

export type CheckMode = "on_demand" | "scheduled" | "unscheduled";

/** A check is its form plus the schedules it has at the active location. */
export type CheckRow = {
  form: FormResponse;
  schedules: TaskTemplateResponse[];
  mode: CheckMode;
};

export function checkMode(
  form: Pick<FormResponse, "onDemand">,
  scheduleCount: number,
): CheckMode {
  if (form.onDemand) return "on_demand";
  return scheduleCount > 0 ? "scheduled" : "unscheduled";
}

export function toCheckRows(checks: readonly CheckResponse[]): CheckRow[] {
  return checks.map(({ form, schedules }) => ({
    form,
    schedules,
    mode: checkMode(form, schedules.length),
  }));
}
