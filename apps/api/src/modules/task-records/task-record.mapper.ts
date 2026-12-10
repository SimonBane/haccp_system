import type {
  FormDefinition,
  RecordCorrective,
  RecordResult,
  RecordValues,
  TaskRecordResponse,
} from "@haccp/shared";
import { FIELD_TYPE, RECORD_KIND } from "@haccp/shared";
import type {
  NewTaskRecordDeviation,
  NewTaskRecordDeviationAnswer,
} from "../../core/db/schema/task-record-deviations.js";
import type { NewTaskRecordReading } from "../../core/db/schema/task-record-readings.js";
import type { TaskRecord } from "../../core/db/schema/task-records.js";

export function toTaskRecordResponse(
  record: TaskRecord,
  corrective: RecordCorrective | null = null,
): TaskRecordResponse {
  return {
    id: record.id,
    kind:
      record.occurrenceId === null
        ? RECORD_KIND.ON_DEMAND
        : RECORD_KIND.SCHEDULED,
    occurrenceId: record.occurrenceId,
    taskTemplateId: record.taskTemplateId,
    formVersionId: record.formVersionId,
    entryDate: record.entryDate,
    entryTime: record.entryTime,
    active: record.voidedAt === null,
    createdAt: record.createdAt.toISOString(),
    createdByUserId: record.createdByUserId,
    recordedAt: record.recordedAt.toISOString(),
    recordedByUserId: record.recordedByUserId,
    voidedAt: record.voidedAt ? record.voidedAt.toISOString() : null,
    voidedByUserId: record.voidedByUserId,
    result: record.result as RecordResult,
    values: record.values,
    corrective,
  };
}

export function toDeviationRows(
  recordId: string,
  corrective: RecordCorrective,
): {
  row: NewTaskRecordDeviation;
  answers: Omit<NewTaskRecordDeviationAnswer, "deviationId">[];
} {
  return {
    row: { taskRecordId: recordId, note: corrective.note },
    answers: corrective.answers.map((answer, position) => ({
      answerId: answer.id,
      label: answer.label,
      position,
    })),
  };
}

/** One typed row per answered measurement; empty optional readings are not trend points. */
export function toReadingRows(params: {
  recordId: string;
  locationId: string;
  targetId: string | null;
  recordedAt: Date;
  definition: FormDefinition;
  values: RecordValues;
}): NewTaskRecordReading[] {
  return params.definition.fields.flatMap((field) => {
    const answer = params.values[field.id];
    if (
      field.type !== FIELD_TYPE.MEASUREMENT ||
      answer?.type !== FIELD_TYPE.MEASUREMENT ||
      answer.value === null
    ) {
      return [];
    }

    return [
      {
        taskRecordId: params.recordId,
        fieldId: field.id,
        locationId: params.locationId,
        targetId: params.targetId,
        parameter: field.parameter,
        value: String(answer.value),
        minValue: answer.min === null ? null : String(answer.min),
        maxValue: answer.max === null ? null : String(answer.max),
        fails: answer.fails,
        recordedAt: params.recordedAt,
      },
    ];
  });
}
