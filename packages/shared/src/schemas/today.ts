import { z } from "zod";
import { recordValuesSchema } from "../lib/form-answers.js";
import {
  itemLimitsSchema,
  recordResultSchema,
  resolvedLimitsSchema,
} from "./form.js";
import { checkAppliesToSchema, checkVersionSummaryMapSchema } from "./check.js";
import {
  deriveTimeSlotFromTime,
  scheduledTimeSchema,
  checkScheduleTimeSlotSchema,
  checkScheduleWeekdaySchema,
  CHECK_SCHEDULE_ALL_WEEKDAYS,
} from "./check-schedule.js";
import {
  RECORD_KIND,
  recordCorrectiveSchema,
  recordKindSchema,
  type RecordCorrective,
} from "./records.js";
import {
  targetAreaSchema,
  targetKindSchema,
  type TargetArea,
  type TargetKind,
} from "./target.js";
import { userSummarySchema } from "./user.js";

export const todayCheckStatusSchema = z.enum([
  "upcoming",
  "pending",
  "completed",
  "overdue",
]);

export type TodayCheckStatus = z.infer<typeof todayCheckStatusSchema>;

export const RECORD_STATE = {
  NONE: "none",
  ACTIVE: "active",
  VOIDED: "voided",
} as const;

export const recordStateSchema = z.enum([
  RECORD_STATE.NONE,
  RECORD_STATE.ACTIVE,
  RECORD_STATE.VOIDED,
]);

export type RecordState = z.infer<typeof recordStateSchema>;

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date must be YYYY-MM-DD" });

export const todayDateQuerySchema = z.object({
  date: isoDateSchema,
});

export type TodayDateQuery = z.infer<typeof todayDateQuerySchema>;

export const todayCheckItemSchema = z.object({
  kind: recordKindSchema,
  /** Null for an on-demand entry, which has no scheduled occurrence. */
  occurrenceId: z.uuid().nullable(),
  /** Set whenever a record exists, voided or not, so edits and voids can address it. */
  recordId: z.uuid().nullable(),
  /** Null for an on-demand entry, which is logged against its check, not a schedule. */
  checkScheduleId: z.uuid().nullable(),
  title: z.string(),
  checkVersionId: z.uuid(),
  targetId: z.uuid().nullable(),
  targetName: z.string().nullable(),
  targetKind: targetKindSchema.nullable(),
  /** The room the check belongs to: the area itself, or the one holding the component or equipment; null when standalone. */
  area: targetAreaSchema.nullable(),
  resolvedLimits: resolvedLimitsSchema,
  scheduledTime: scheduledTimeSchema,
  timeSlot: checkScheduleTimeSlotSchema,
  date: isoDateSchema,
  /** For an on-demand entry, when it was first logged. */
  availableAt: z.iso.datetime(),
  dueAt: z.iso.datetime().nullable(),
  recordState: recordStateSchema,
  status: todayCheckStatusSchema,
  completedAt: z.iso.datetime().nullable(),
  completedBy: userSummarySchema.nullable(),
  /** Only an active record's answers; a voided record renders as not done. */
  result: recordResultSchema.nullable(),
  values: recordValuesSchema.nullable(),
  corrective: recordCorrectiveSchema.nullable(),
});

export type TodayCheckItem = z.infer<typeof todayCheckItemSchema>;

/** A check staff can log whenever it happens; `resolvedLimits` are its defaults, before an item's own range. */
export const todayOnDemandCheckSchema = z.object({
  checkId: z.uuid(),
  name: z.string(),
  checkVersionId: z.uuid(),
  appliesTo: checkAppliesToSchema,
  resolvedLimits: resolvedLimitsSchema,
});

export type TodayOnDemandCheck = z.infer<typeof todayOnDemandCheckSchema>;

/** An item at the location a per-item on-demand check can be logged against. */
export const todayOnDemandItemSchema = z.object({
  targetId: z.uuid(),
  targetName: z.string(),
  limits: itemLimitsSchema,
});

export type TodayOnDemandItem = z.infer<typeof todayOnDemandItemSchema>;

export const todayResponseSchema = z.object({
  date: isoDateSchema,
  locationId: z.uuid(),
  currentUserId: z.uuid(),
  checkVersions: checkVersionSummaryMapSchema,
  sections: z.object({
    morning: z.array(todayCheckItemSchema),
    afternoon: z.array(todayCheckItemSchema),
    evening: z.array(todayCheckItemSchema),
  }),
  onDemand: z.object({
    checks: z.array(todayOnDemandCheckSchema),
    /** Shared by every per-item check: any active item at the location. */
    items: z.array(todayOnDemandItemSchema),
    /** Active on-demand entries on this date, oldest first. */
    entries: z.array(todayCheckItemSchema),
  }),
});

export type TodayResponse = z.infer<typeof todayResponseSchema>;

function jsDayToWeekday(
  day: number,
): z.infer<typeof checkScheduleWeekdaySchema> {
  // JS weekday 0=Sunday.
  const map: Array<z.infer<typeof checkScheduleWeekdaySchema>> = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  return map[day];
}

export function getWeekdayFromDate(
  date: string,
): z.infer<typeof checkScheduleWeekdaySchema> {
  const [yearS, monthS, dayS] = date.split("-");
  const year = Number(yearS);
  const month = Number(monthS);
  const day = Number(dayS);

  // Parse the calendar date in UTC so the server zone cannot shift the weekday.
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const weekday = jsDayToWeekday(utcDate.getUTCDay());

  if (!CHECK_SCHEDULE_ALL_WEEKDAYS.includes(weekday)) {
    throw new Error(`Invalid weekday derived from ${date}`);
  }

  return weekday;
}

export type ActiveCheckRecordCandidate = {
  recordedAt: Date;
  voidedAt: Date | null;
};

export function deriveRecordState(
  record: ActiveCheckRecordCandidate | null,
): RecordState {
  if (!record) return RECORD_STATE.NONE;
  return record.voidedAt === null ? RECORD_STATE.ACTIVE : RECORD_STATE.VOIDED;
}

export function deriveTodayCheckStatusFromOccurrence(params: {
  recordState: RecordState;
  availableAt: Date;
  dueAt: Date | null;
  now: Date;
}): TodayCheckStatus {
  if (params.recordState === RECORD_STATE.ACTIVE) return "completed";
  if (params.now.getTime() < params.availableAt.getTime()) return "upcoming";
  if (params.dueAt !== null && params.now.getTime() >= params.dueAt.getTime()) {
    return "overdue";
  }
  return "pending";
}

export type TodayRecordAnswers = {
  result: TodayCheckItem["result"];
  values: TodayCheckItem["values"];
  corrective: RecordCorrective | null;
};

export function buildTodayCheckItemFromOccurrence(params: {
  occurrenceId: string;
  recordId: string | null;
  checkScheduleId: string;
  title: string;
  checkVersionId: string;
  targetId: string | null;
  targetName: string | null;
  targetKind?: TargetKind | null;
  area?: TargetArea | null;
  resolvedLimits: TodayCheckItem["resolvedLimits"];
  scheduledTime: TodayCheckItem["scheduledTime"];
  date: TodayCheckItem["date"];
  availableAt: Date;
  dueAt: Date | null;
  now: Date;
  record: ActiveCheckRecordCandidate | null;
  recordedBy: z.infer<typeof userSummarySchema> | null;
  answers?: TodayRecordAnswers | null;
}): TodayCheckItem {
  const recordState = deriveRecordState(params.record);
  const active = recordState === RECORD_STATE.ACTIVE;
  const timeSlot = deriveTimeSlotFromTime(params.scheduledTime);
  const answers = active ? (params.answers ?? null) : null;

  return {
    kind: RECORD_KIND.SCHEDULED,
    occurrenceId: params.occurrenceId,
    recordId: params.recordId,
    checkScheduleId: params.checkScheduleId,
    title: params.title,
    checkVersionId: params.checkVersionId,
    targetId: params.targetId,
    targetName: params.targetName,
    targetKind: params.targetKind ?? null,
    area: params.area ?? null,
    resolvedLimits: params.resolvedLimits,
    scheduledTime: params.scheduledTime,
    timeSlot,
    date: params.date,
    availableAt: params.availableAt.toISOString(),
    dueAt: params.dueAt === null ? null : params.dueAt.toISOString(),
    recordState,
    status: deriveTodayCheckStatusFromOccurrence({
      recordState,
      availableAt: params.availableAt,
      dueAt: params.dueAt,
      now: params.now,
    }),
    completedAt: active ? params.record!.recordedAt.toISOString() : null,
    completedBy: active ? params.recordedBy : null,
    result: answers?.result ?? null,
    values: answers?.values ?? null,
    corrective: answers?.corrective ?? null,
  };
}

export function buildTodayEntryItem(params: {
  recordId: string;
  title: string;
  checkVersionId: string;
  targetId: string | null;
  targetName: string | null;
  targetKind?: TargetKind | null;
  area?: TargetArea | null;
  resolvedLimits: TodayCheckItem["resolvedLimits"];
  entryDate: TodayCheckItem["date"];
  entryTime: TodayCheckItem["scheduledTime"];
  createdAt: Date;
  recordedAt: Date;
  recordedBy: z.infer<typeof userSummarySchema> | null;
  answers: TodayRecordAnswers;
}): TodayCheckItem {
  return {
    kind: RECORD_KIND.ON_DEMAND,
    occurrenceId: null,
    recordId: params.recordId,
    checkScheduleId: null,
    title: params.title,
    checkVersionId: params.checkVersionId,
    targetId: params.targetId,
    targetName: params.targetName,
    targetKind: params.targetKind ?? null,
    area: params.area ?? null,
    resolvedLimits: params.resolvedLimits,
    scheduledTime: params.entryTime,
    timeSlot: deriveTimeSlotFromTime(params.entryTime),
    date: params.entryDate,
    availableAt: params.createdAt.toISOString(),
    dueAt: null,
    recordState: RECORD_STATE.ACTIVE,
    status: "completed",
    completedAt: params.recordedAt.toISOString(),
    completedBy: params.recordedBy,
    result: params.answers.result,
    values: params.answers.values,
    corrective: params.answers.corrective,
  };
}
