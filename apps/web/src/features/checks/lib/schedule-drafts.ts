import {
  FORM_APPLIES_TO,
  type CheckBase,
  type CheckScheduleInput,
  type FormAppliesTo,
  type ScheduleFieldsInput,
  type TaskTemplateResponse,
} from "@haccp/shared";

/** A schedule in the check's draft; `key` tells drafts apart before a new one has an id. */
export type ScheduleDraft = ScheduleFieldsInput & { key: string; id?: string };

/** The check's schedules at one location, as saved and as drafted. */
export type ScheduleState = {
  locationId: string;
  saved: ScheduleDraft[];
  draft: ScheduleDraft[];
  base: CheckBase["schedules"];
};

export function scheduleDraftOf(schedule: TaskTemplateResponse): ScheduleDraft {
  return {
    key: schedule.id,
    id: schedule.id,
    weekdays: schedule.weekdays,
    scheduledTimes: schedule.scheduledTimes,
    targets: schedule.targets.map(({ targetId }) => ({ targetId })),
    completionOpensBeforeMinutes: schedule.completionOpensBeforeMinutes,
    completionDueAfterMinutes: schedule.completionDueAfterMinutes,
  };
}

export function loadSchedules(
  locationId: string,
  schedules: TaskTemplateResponse[],
): ScheduleState {
  const drafts = schedules.map(scheduleDraftOf);
  return {
    locationId,
    saved: drafts,
    draft: drafts,
    base: schedules.map(({ id, updatedAt }) => ({ id, updatedAt })),
  };
}

export function toScheduleInput(
  draft: ScheduleDraft,
  appliesTo: FormAppliesTo | null,
): CheckScheduleInput {
  return {
    ...(draft.id ? { id: draft.id } : {}),
    weekdays: draft.weekdays,
    scheduledTimes: draft.scheduledTimes,
    targets: appliesTo === FORM_APPLIES_TO.LOCATION ? [] : draft.targets,
    completionOpensBeforeMinutes: draft.completionOpensBeforeMinutes,
    completionDueAfterMinutes: draft.completionDueAfterMinutes,
  };
}

export function sameScheduleDrafts(
  left: readonly ScheduleDraft[],
  right: readonly ScheduleDraft[],
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** A per-item check needs items on every schedule, which a change of what it applies to can undo. */
export function scheduleHasIssue(
  schedule: ScheduleFieldsInput,
  appliesTo: FormAppliesTo | null,
): boolean {
  return (
    schedule.weekdays.length === 0 ||
    schedule.scheduledTimes.length === 0 ||
    (appliesTo === FORM_APPLIES_TO.PER_ITEM && schedule.targets.length === 0)
  );
}
