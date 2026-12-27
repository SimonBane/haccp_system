import type { CheckScheduleResponse } from "@haccp/shared";
import { sortScheduledTimes, sortWeekdays, instantToIso } from "@haccp/shared";
import type {
  CheckScheduleWithCheckRow,
  ScheduleTargetRow,
} from "./check-schedule.repository.js";

function toCheckScheduleResponse(
  row: CheckScheduleWithCheckRow,
  targets: ScheduleTargetRow[],
): CheckScheduleResponse {
  const { schedule } = row;

  return {
    id: schedule.id,
    locationId: schedule.locationId,
    checkId: schedule.checkId,
    checkName: row.checkName,
    checkCategory: row.checkCategory as CheckScheduleResponse["checkCategory"],
    weekdays: sortWeekdays(
      schedule.weekdays as CheckScheduleResponse["weekdays"],
    ),
    scheduledTimes: sortScheduledTimes(schedule.scheduledTimes),
    targets: targets.map((target) => ({
      targetId: target.targetId,
      targetName: target.targetLabel,
    })),
    completionOpensBeforeMinutes: schedule.completionOpensBeforeMinutes,
    completionDueAfterMinutes: schedule.completionDueAfterMinutes,
    createdAt: instantToIso(schedule.createdAt),
    updatedAt: instantToIso(schedule.updatedAt),
  };
}

/** Pairs each schedule with its own targets in one pass over both lists. */
export function toCheckScheduleResponses(
  rows: CheckScheduleWithCheckRow[],
  targets: ScheduleTargetRow[],
): CheckScheduleResponse[] {
  const targetsBySchedule = new Map<string, ScheduleTargetRow[]>();
  for (const target of targets) {
    const list = targetsBySchedule.get(target.checkScheduleId) ?? [];
    list.push(target);
    targetsBySchedule.set(target.checkScheduleId, list);
  }

  return rows.map((row) =>
    toCheckScheduleResponse(row, targetsBySchedule.get(row.schedule.id) ?? []),
  );
}
