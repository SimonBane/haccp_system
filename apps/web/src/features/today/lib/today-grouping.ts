import type { TodayResponse, TodayTaskItem } from "@haccp/shared";

/** A scheduled check is keyed by its occurrence; an on-demand entry by its record. */
export function todayItemKey(task: TodayTaskItem): string {
  return task.occurrenceId ?? task.recordId ?? "";
}

export function flatTodayTasks(response: TodayResponse): TodayTaskItem[] {
  return [
    ...response.sections.morning,
    ...response.sections.afternoon,
    ...response.sections.evening,
  ];
}
