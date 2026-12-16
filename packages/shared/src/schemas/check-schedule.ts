import { z } from "zod";
import { checkCategorySchema } from "./check.js";

export const checkScheduleWeekdaySchema = z.enum([
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
]);

export type CheckScheduleWeekday = z.infer<typeof checkScheduleWeekdaySchema>;

export const checkScheduleTimeSlotSchema = z.enum([
  "morning",
  "afternoon",
  "evening",
]);

export type CheckScheduleTimeSlot = z.infer<typeof checkScheduleTimeSlotSchema>;

export const CHECK_SCHEDULE_ALL_WEEKDAYS: CheckScheduleWeekday[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

export const CHECK_SCHEDULE_WEEKDAYS: CheckScheduleWeekday[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
];

export const CHECK_SCHEDULE_MINUTES = ["00", "15", "30", "45"] as const;

export type CheckScheduleMinute = (typeof CHECK_SCHEDULE_MINUTES)[number];

export const CHECK_SCHEDULE_HOURS = Array.from({ length: 24 }, (_, hour) =>
  String(hour).padStart(2, "0"),
);

export const CHECK_SCHEDULE_MAX_SCHEDULED_TIMES = 12;

export const CHECK_SCHEDULE_SLOT_THRESHOLDS = {
  morningStart: 5 * 60,
  morningEnd: 11 * 60 + 59,
  afternoonStart: 12 * 60,
  afternoonEnd: 16 * 60 + 59,
} as const;

export const CHECK_SCHEDULE_COMPLETION_MINUTES_MIN = 0;
export const CHECK_SCHEDULE_COMPLETION_MINUTES_MAX = 1440;
export const CHECK_SCHEDULE_COMPLETION_OPENS_BEFORE_DEFAULT_MINUTES = 1440;
export const CHECK_SCHEDULE_COMPLETION_DUE_AFTER_DEFAULT_MINUTES = 0;

const scheduledTimePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const scheduledTimeSchema = z
  .string()
  .regex(scheduledTimePattern, { error: "Time must be in HH:MM format" });

export function parseScheduledTimeToMinutes(time: string): number {
  const [hourPart, minutePart] = time.split(":");
  return Number(hourPart) * 60 + Number(minutePart);
}

export function composeScheduledTime(hour: string, minute: string): string {
  return `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
}

export const CHECK_SCHEDULE_TIME_OPTIONS: string[] =
  CHECK_SCHEDULE_HOURS.flatMap((hour) =>
    CHECK_SCHEDULE_MINUTES.map((minute) => composeScheduledTime(hour, minute)),
  );

export function normalizeScheduledTimeInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const parts = trimmed.split(":");
  if (parts.length !== 2) return null;

  const hour = parts[0].padStart(2, "0");
  const minute = parts[1].padStart(2, "0");
  const candidate = `${hour}:${minute}`;

  return scheduledTimePattern.test(candidate) ? candidate : null;
}

export function splitScheduledTime(time: string): {
  hour: string;
  minute: string;
} {
  const [hour, minute] = time.split(":");
  return { hour, minute };
}

export function deriveTimeSlotFromTime(time: string): CheckScheduleTimeSlot {
  const minutes = parseScheduledTimeToMinutes(time);
  const { morningStart, morningEnd, afternoonStart, afternoonEnd } =
    CHECK_SCHEDULE_SLOT_THRESHOLDS;

  if (minutes >= morningStart && minutes <= morningEnd) {
    return "morning";
  }

  if (minutes >= afternoonStart && minutes <= afternoonEnd) {
    return "afternoon";
  }

  return "evening";
}

export function sortWeekdays(
  weekdays: CheckScheduleWeekday[],
): CheckScheduleWeekday[] {
  const order = new Map(
    CHECK_SCHEDULE_ALL_WEEKDAYS.map((weekday, index) => [weekday, index]),
  );

  return [...weekdays].sort(
    (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0),
  );
}

export function sortScheduledTimes(times: string[]): string[] {
  return [...times].sort(
    (a, b) => parseScheduledTimeToMinutes(a) - parseScheduledTimeToMinutes(b),
  );
}

export function formatScheduledTimes(times: string[]): string {
  return sortScheduledTimes(times).join(", ");
}

export const completionOpensBeforeMinutesSchema = z
  .number()
  .int()
  .min(CHECK_SCHEDULE_COMPLETION_MINUTES_MIN)
  .max(CHECK_SCHEDULE_COMPLETION_MINUTES_MAX);

export const completionDueAfterMinutesSchema = z
  .number()
  .int()
  .min(CHECK_SCHEDULE_COMPLETION_MINUTES_MIN)
  .max(CHECK_SCHEDULE_COMPLETION_MINUTES_MAX)
  .nullable();

export const CHECK_SCHEDULE_MAX_TARGETS = 50;

export const checkScheduleTargetInputSchema = z.object({
  targetId: z.uuid(),
});

export type CheckScheduleTargetInput = z.infer<
  typeof checkScheduleTargetInputSchema
>;

/** When and on what a schedule runs; the check it belongs to is set apart. */
export const scheduleFieldsSchema = z.object({
  weekdays: z
    .array(checkScheduleWeekdaySchema)
    .min(1, { error: "Select at least one weekday" })
    .superRefine((value, ctx) => {
      const unique = new Set(value);
      if (unique.size !== value.length) {
        ctx.addIssue({
          code: "custom",
          message: "Weekdays must be unique",
        });
      }
    }),
  scheduledTimes: z
    .array(scheduledTimeSchema)
    .min(1, { error: "Add at least one time" })
    .max(CHECK_SCHEDULE_MAX_SCHEDULED_TIMES, {
      error: `At most ${CHECK_SCHEDULE_MAX_SCHEDULED_TIMES} times per schedule`,
    })
    .superRefine((value, ctx) => {
      const unique = new Set(value);
      if (unique.size !== value.length) {
        ctx.addIssue({
          code: "custom",
          message: "Times must be unique",
        });
      }
    }),
  targets: z
    .array(checkScheduleTargetInputSchema)
    .max(CHECK_SCHEDULE_MAX_TARGETS)
    .default([])
    .superRefine((value, ctx) => {
      const unique = new Set(value.map((target) => target.targetId));
      if (unique.size !== value.length) {
        ctx.addIssue({
          code: "custom",
          message: "Targets must be unique",
        });
      }
    }),
  completionOpensBeforeMinutes: completionOpensBeforeMinutesSchema.default(
    CHECK_SCHEDULE_COMPLETION_OPENS_BEFORE_DEFAULT_MINUTES,
  ),
  completionDueAfterMinutes: completionDueAfterMinutesSchema.default(
    CHECK_SCHEDULE_COMPLETION_DUE_AFTER_DEFAULT_MINUTES,
  ),
});

export type ScheduleFieldsInput = z.infer<typeof scheduleFieldsSchema>;

export const checkScheduleTargetResponseSchema = z.object({
  targetId: z.uuid(),
  targetName: z.string(),
});

export type CheckScheduleTargetResponse = z.infer<
  typeof checkScheduleTargetResponseSchema
>;

export const checkScheduleResponseSchema = z.object({
  id: z.uuid(),
  locationId: z.uuid(),
  checkId: z.uuid(),
  checkName: z.string(),
  checkCategory: checkCategorySchema,
  weekdays: z.array(checkScheduleWeekdaySchema),
  scheduledTimes: z.array(scheduledTimeSchema),
  targets: z.array(checkScheduleTargetResponseSchema),
  completionOpensBeforeMinutes: z.number().int(),
  completionDueAfterMinutes: z.number().int().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type CheckScheduleResponse = z.infer<typeof checkScheduleResponseSchema>;
