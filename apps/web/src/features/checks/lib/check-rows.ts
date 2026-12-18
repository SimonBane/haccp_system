import type {
  CheckResponse,
  CheckDetails,
  CheckScheduleResponse,
} from "@haccp/shared";

export type CheckMode = "on_demand" | "scheduled" | "unscheduled";

/** A check is its form plus the schedules it has at the active location. */
export type CheckRow = {
  check: CheckDetails;
  schedules: CheckScheduleResponse[];
  mode: CheckMode;
};

export function checkMode(
  form: Pick<CheckDetails, "onDemand">,
  scheduleCount: number,
): CheckMode {
  if (form.onDemand) return "on_demand";
  return scheduleCount > 0 ? "scheduled" : "unscheduled";
}

export function toCheckRows(checks: readonly CheckResponse[]): CheckRow[] {
  return checks.map(({ check, schedules }) => ({
    check,
    schedules,
    mode: checkMode(check, schedules.length),
  }));
}

/** Matches the check's name anywhere, ignoring case and the spaces around the query. */
export function filterCheckRows(rows: CheckRow[], query: string): CheckRow[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return rows;
  return rows.filter((row) =>
    row.check.name.toLocaleLowerCase().includes(needle),
  );
}
