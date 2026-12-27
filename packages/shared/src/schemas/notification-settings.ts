import { z } from "zod";
import {
  CHECK_SCHEDULE_HOURS,
  checkScheduleWeekdaySchema,
} from "./check-schedule.js";
import { recordsCalendarDateSchema } from "./records.js";

/** As the end of a range, the end of that day. */
export const MIDNIGHT = "00:00";

/** When a pause until tomorrow ends on a day without working hours. */
export const PAUSE_FALLBACK_TIME = "06:00";

/** Every time `halfHourSchema` accepts, in order. */
export const HALF_HOURS = CHECK_SCHEDULE_HOURS.flatMap((hour) => [
  `${hour}:00`,
  `${hour}:30`,
]);

const halfHourSchema = z.string().regex(/^([01]\d|2[0-3]):(00|30)$/, {
  error: "Time must be on the hour or half hour",
});

const workingRangeSchema = z
  .object({ from: halfHourSchema, to: halfHourSchema })
  .refine(({ from, to }) => to === MIDNIGHT || from < to, {
    error: "The end must be after the start",
  });

export type WorkingRange = z.infer<typeof workingRangeSchema>;

const workingHoursSchema = z
  .record(checkScheduleWeekdaySchema, workingRangeSchema.nullable())
  // The database keeps no rows for a day off, so seven of them would read as any time.
  .refine((hours) => Object.values(hours).some((range) => range !== null), {
    error: "Set hours for at least one day",
  });

export type WorkingHours = z.infer<typeof workingHoursSchema>;

export const notificationSettingsResponseSchema = z.object({
  enabled: z.boolean(),
  /** Null is any time. */
  workingHours: workingHoursSchema.nullable(),
  pausedUntil: z.iso.datetime().nullable(),
});

export type NotificationSettings = z.infer<
  typeof notificationSettingsResponseSchema
>;

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: true,
  workingHours: null,
  pausedUntil: null,
};

export const updateNotificationSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    workingHours: workingHoursSchema.nullable().optional(),
  })
  .refine(
    ({ enabled, workingHours }) =>
      enabled !== undefined || workingHours !== undefined,
    { error: "Nothing to update" },
  );

export type UpdateNotificationSettings = z.infer<
  typeof updateNotificationSettingsSchema
>;

export const pauseNotificationsSchema = z.discriminatedUnion("until", [
  z.object({ until: z.literal("hour") }),
  z.object({ until: z.literal("tomorrow") }),
  z.object({
    until: z.literal("moment"),
    date: recordsCalendarDateSchema,
    time: halfHourSchema,
  }),
]);

export type PauseNotifications = z.infer<typeof pauseNotificationsSchema>;
