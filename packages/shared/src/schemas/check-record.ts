import { z } from "zod";
import { answersInputSchema, recordValuesSchema } from "../lib/form-answers.js";
import {
  CORRECTIVE_ACTION_MAX_LENGTH,
  CORRECTIVE_MAX_ANSWERS,
  formElementIdSchema,
  recordResultSchema,
} from "./form.js";
import {
  recordCorrectiveSchema,
  recordKindSchema,
  recordsCalendarDateSchema,
} from "./records.js";
import { scheduledTimeSchema } from "./check-schedule.js";

const recordAnswersSchema = z.object({
  values: answersInputSchema,
  correctiveNote: z
    .string()
    .trim()
    .max(CORRECTIVE_ACTION_MAX_LENGTH)
    .optional(),
  correctiveAnswerIds: z
    .array(formElementIdSchema)
    .max(CORRECTIVE_MAX_ANSWERS)
    .optional(),
});

export const checkRecordInputSchema = recordAnswersSchema.extend({
  /** The `recordedAt` the person saw; an active record saved since is not replaced. */
  seenRecordedAt: z.iso.datetime({ precision: 3 }).nullable().optional(),
});

export type CheckRecordInput = z.infer<typeof checkRecordInputSchema>;

export const onDemandRecordInputSchema = recordAnswersSchema.extend({
  /** The version the check was filled against; a newer one means the client must reload. */
  checkVersionId: z.uuid(),
  targetId: z.uuid().nullable(),
  entryDate: recordsCalendarDateSchema,
  entryTime: scheduledTimeSchema,
});

export type OnDemandRecordInput = z.infer<typeof onDemandRecordInputSchema>;

export const checkRecordParamSchema = z.object({
  locationId: z.uuid(),
  occurrenceId: z.uuid(),
});

export type CheckRecordParam = z.infer<typeof checkRecordParamSchema>;

export const recordParamSchema = z.object({
  locationId: z.uuid(),
  recordId: z.uuid(),
});

export type RecordParam = z.infer<typeof recordParamSchema>;

export const onDemandCheckParamSchema = z.object({
  locationId: z.uuid(),
  checkId: z.uuid(),
});

export type OnDemandCheckParam = z.infer<typeof onDemandCheckParamSchema>;

export const checkRecordResponseSchema = z.object({
  id: z.uuid(),
  kind: recordKindSchema,
  occurrenceId: z.uuid().nullable(),
  checkScheduleId: z.uuid().nullable(),
  checkVersionId: z.uuid(),
  entryDate: recordsCalendarDateSchema,
  entryTime: scheduledTimeSchema,
  active: z.boolean(),
  createdAt: z.iso.datetime(),
  createdByUserId: z.uuid(),
  recordedAt: z.iso.datetime(),
  recordedByUserId: z.uuid(),
  voidedAt: z.iso.datetime().nullable(),
  voidedByUserId: z.uuid().nullable(),
  result: recordResultSchema,
  values: recordValuesSchema,
  corrective: recordCorrectiveSchema.nullable(),
});

export type CheckRecordResponse = z.infer<typeof checkRecordResponseSchema>;
