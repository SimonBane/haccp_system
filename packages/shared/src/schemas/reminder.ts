import { z } from "zod";

/** A reminder is at most a day from its check time; the database holds the same limit. */
export const REMINDER_OFFSET_LIMIT_MINUTES = 1440;

export const CHECK_MAX_REMINDERS = 5;

export const reminderInputSchema = z.object({
  /** Minutes from the check time: negative before it, 0 at it, positive after. */
  offsetMinutes: z
    .int()
    .min(-REMINDER_OFFSET_LIMIT_MINUTES)
    .max(REMINDER_OFFSET_LIMIT_MINUTES),
});

export type ReminderInput = z.infer<typeof reminderInputSchema>;

export const reminderResponseSchema = z.object({ offsetMinutes: z.int() });

export type ReminderResponse = z.infer<typeof reminderResponseSchema>;

export const checkRemindersSchema = z
  .array(reminderInputSchema)
  .max(CHECK_MAX_REMINDERS)
  .superRefine((value, ctx) => {
    const offsets = new Set(value.map(({ offsetMinutes }) => offsetMinutes));
    if (offsets.size !== value.length) {
      ctx.addIssue({ code: "custom", message: "Reminders must be unique" });
    }
  });
