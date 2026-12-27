import type {
  CorrectiveAnswer,
  RecordCorrective,
  RecordResult,
  TargetArea,
  TargetKind,
  TodayOnDemandCheck,
  TodayCheckItem,
} from "@haccp/shared";
import {
  TARGET_KIND,
  buildTodayEntryItem,
  buildTodayCheckItemFromOccurrence,
  checkTargetLabel,
  parseScheduledTimeToMinutes,
  resolveLimits,
} from "@haccp/shared";
import type { CheckWithLatestVersion } from "../checks/check.repository.js";
import type {
  OccurrenceWithRecordRow,
  OnDemandEntryRow,
} from "./today.repository.js";

function todayItemKey(item: TodayCheckItem): string {
  return item.occurrenceId ?? item.recordId ?? "";
}

// Explicit fields: Vercel's build checks without strictNullChecks, where Zod makes nullable keys optional.
function targetLabel(item: TodayCheckItem): string | null {
  return checkTargetLabel({
    targetName: item.targetName,
    targetKind: item.targetKind,
    area: item.area,
  });
}

/** Within a time, by label: a component's leads with its room, so one walk covers "Kitchen 2 › Floor" then "› Walls". */
export function sortItemsByScheduledTime(
  items: TodayCheckItem[],
): TodayCheckItem[] {
  return [...items].sort((a, b) => {
    const byTime =
      parseScheduledTimeToMinutes(a.scheduledTime) -
      parseScheduledTimeToMinutes(b.scheduledTime);
    if (byTime !== 0) return byTime;
    const byTarget = (targetLabel(a) ?? "").localeCompare(targetLabel(b) ?? "");
    if (byTarget !== 0) return byTarget;
    const byTitle = a.title.localeCompare(b.title);
    if (byTitle !== 0) return byTitle;
    return todayItemKey(a) < todayItemKey(b) ? -1 : 1;
  });
}

function areaOf(
  row: Pick<
    OccurrenceWithRecordRow,
    | "targetId"
    | "targetKind"
    | "targetLiveName"
    | "targetParentId"
    | "targetParentName"
  >,
): TargetArea | null {
  if (
    row.targetKind === TARGET_KIND.AREA &&
    row.targetId &&
    row.targetLiveName
  ) {
    return { id: row.targetId, name: row.targetLiveName };
  }
  return row.targetParentId && row.targetParentName
    ? { id: row.targetParentId, name: row.targetParentName }
    : null;
}

function toCorrective(row: {
  deviationId: string | null;
  correctiveNote: string | null;
  correctiveAnswers: CorrectiveAnswer[] | null;
}): RecordCorrective | null {
  return row.deviationId === null
    ? null
    : { answers: row.correctiveAnswers ?? [], note: row.correctiveNote };
}

export function toTodayCheckItem(
  row: OccurrenceWithRecordRow,
  now: Temporal.Instant,
): TodayCheckItem {
  const record =
    row.recordedAt !== null
      ? { recordedAt: row.recordedAt, voidedAt: row.voidedAt }
      : null;

  const recordedBy =
    row.recordedAt !== null && row.recordedByUserId !== null
      ? {
          id: row.recordedByUserId,
          firstName: row.recordedByFirstName ?? "",
          lastName: row.recordedByLastName ?? "",
        }
      : null;

  const answers =
    row.result !== null && row.values !== null
      ? {
          result: row.result as RecordResult,
          values: row.values,
          corrective: toCorrective(row),
        }
      : null;

  return buildTodayCheckItemFromOccurrence({
    occurrenceId: row.occurrenceId,
    recordId: row.recordId,
    checkScheduleId: row.checkScheduleId,
    title: row.title,
    checkVersionId: row.checkVersionId,
    targetId: row.targetId,
    targetName: row.targetName,
    targetKind: row.targetKind as TargetKind | null,
    area: areaOf(row),
    resolvedLimits: row.resolvedLimits,
    scheduledTime: row.scheduledTime,
    date: row.occurrenceDate,
    availableAt: row.availableAt,
    dueAt: row.dueAt,
    now,
    record,
    recordedBy,
    answers,
  });
}

export function toTodayEntryItem(row: OnDemandEntryRow): TodayCheckItem {
  return buildTodayEntryItem({
    recordId: row.recordId,
    title: row.title,
    checkVersionId: row.checkVersionId,
    targetId: row.targetId,
    targetName: row.targetName,
    targetKind: row.targetKind as TargetKind | null,
    area: areaOf(row),
    resolvedLimits: row.resolvedLimits,
    entryDate: row.entryDate,
    entryTime: row.entryTime,
    createdAt: row.createdAt,
    recordedAt: row.recordedAt,
    recordedBy: {
      id: row.recordedByUserId,
      firstName: row.recordedByFirstName ?? "",
      lastName: row.recordedByLastName ?? "",
    },
    answers: {
      result: row.result as RecordResult,
      values: row.values,
      corrective: toCorrective(row),
    },
  });
}

export function toTodayOnDemandCheck({
  check,
  latestVersion,
}: CheckWithLatestVersion): TodayOnDemandCheck {
  return {
    checkId: check.id,
    name: check.name,
    checkVersionId: latestVersion.id,
    appliesTo: check.appliesTo as TodayOnDemandCheck["appliesTo"],
    resolvedLimits: resolveLimits(latestVersion.definition, null),
  };
}
