import type { TodayResponse, TodayCheckItem } from "@haccp/shared";

/** A scheduled check is keyed by its occurrence; an on-demand entry by its record. */
export function todayItemKey(task: TodayCheckItem): string {
  return task.occurrenceId ?? task.recordId ?? "";
}

export function flatTodayChecks(response: TodayResponse): TodayCheckItem[] {
  return [
    ...response.sections.morning,
    ...response.sections.afternoon,
    ...response.sections.evening,
  ];
}
