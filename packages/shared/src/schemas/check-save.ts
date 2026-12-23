import { z } from "zod";
import { checkFieldsSchema, checkDetailsSchema } from "./check.js";
import {
  scheduleFieldsSchema,
  checkScheduleResponseSchema,
} from "./check-schedule.js";
import { checkRemindersSchema, reminderResponseSchema } from "./reminder.js";

/** A check's schedules at one location; more than this is a sign of a mistake, not a plan. */
export const CHECK_MAX_SCHEDULES = 10;

/** A schedule in a check's draft: with `id` it changes that schedule, without it adds one. */
export const checkScheduleInputSchema = scheduleFieldsSchema.extend({
  id: z.uuid().optional(),
});

export type CheckScheduleInput = z.infer<typeof checkScheduleInputSchema>;

const schedulesSchema = z
  .array(checkScheduleInputSchema)
  .max(CHECK_MAX_SCHEDULES)
  .default([])
  .superRefine((value, ctx) => {
    const ids = value.flatMap((schedule) => (schedule.id ? [schedule.id] : []));
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", message: "Schedules must be unique" });
    }
  });

function noScheduleWhenOnDemand(
  value: { onDemand: boolean; schedules: unknown[] },
  ctx: z.RefinementCtx,
) {
  if (value.onDemand && value.schedules.length > 0) {
    ctx.addIssue({
      code: "custom",
      path: ["schedules"],
      message: "A check logged when needed has no schedule",
    });
  }
}

function remindersNeedSchedule(
  value: { schedules: unknown[]; reminders?: unknown[] },
  ctx: z.RefinementCtx,
) {
  if (value.reminders?.length && value.schedules.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["reminders"],
      message: "A check with no schedule has no reminders",
    });
  }
}

export const createCheckSchema = checkFieldsSchema
  .extend({
    /** The location's schedules after saving: any it has that are left out stop. */
    schedules: schedulesSchema,
    reminders: checkRemindersSchema.default([]),
  })
  .superRefine(noScheduleWhenOnDemand)
  .superRefine(remindersNeedSchedule);

export type CreateCheckInput = z.infer<typeof createCheckSchema>;

export const checkBaseSchema = z.object({
  updatedAt: z.iso.datetime(),
  schedules: z.array(z.object({ id: z.uuid(), updatedAt: z.iso.datetime() })),
});

export type CheckBase = z.infer<typeof checkBaseSchema>;

export const updateCheckSchema = checkFieldsSchema
  .extend({
    schedules: schedulesSchema,
    /** Left out keeps the stored ones, so a tab opened before reminders existed cannot wipe them. */
    reminders: checkRemindersSchema.optional(),
    /** The check as the draft was opened; a save over someone else's change is refused. */
    base: checkBaseSchema,
  })
  .superRefine(noScheduleWhenOnDemand)
  .superRefine(remindersNeedSchedule);

export type UpdateCheckInput = z.infer<typeof updateCheckSchema>;

export const checkResponseSchema = z.object({
  check: checkDetailsSchema,
  /** The check's schedules at the location it was saved for. */
  schedules: z.array(checkScheduleResponseSchema),
  /** Shared by all of its schedules, earliest first. */
  reminders: z.array(reminderResponseSchema),
});

export type CheckResponse = z.infer<typeof checkResponseSchema>;

export const checkListResponseSchema = z.object({
  items: z.array(checkResponseSchema),
});

export type CheckListResponse = z.infer<typeof checkListResponseSchema>;

/** The draft's starting point, so a save can tell whether someone else changed the check meanwhile. */
export function checkBaseOf(
  check: { updatedAt: string },
  schedules: { id: string; updatedAt: string }[],
): CheckBase {
  return {
    updatedAt: check.updatedAt,
    schedules: schedules.map(({ id, updatedAt }) => ({ id, updatedAt })),
  };
}
