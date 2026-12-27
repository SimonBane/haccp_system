import type {
  FormDefinition,
  RecordCorrective,
  RecordResult,
  RecordValues,
  CheckRecordResponse,
} from "@haccp/shared";
import { FIELD_TYPE, RECORD_KIND, instantToIso } from "@haccp/shared";
import type {
  NewCheckRecordDeviation,
  NewCheckRecordDeviationAnswer,
} from "../../core/db/schema/check-record-deviations.js";
import type { NewCheckRecordReading } from "../../core/db/schema/check-record-readings.js";
import type { CheckRecord } from "../../core/db/schema/check-records.js";

export function toCheckRecordResponse(
  record: CheckRecord,
  corrective: RecordCorrective | null = null,
): CheckRecordResponse {
  return {
    id: record.id,
    kind:
      record.occurrenceId === null
        ? RECORD_KIND.ON_DEMAND
        : RECORD_KIND.SCHEDULED,
    occurrenceId: record.occurrenceId,
    checkScheduleId: record.checkScheduleId,
    checkVersionId: record.checkVersionId,
    entryDate: record.entryDate,
    entryTime: record.entryTime,
    active: record.voidedAt === null,
    createdAt: instantToIso(record.createdAt),
    createdByUserId: record.createdByUserId,
    recordedAt: instantToIso(record.recordedAt),
    recordedByUserId: record.recordedByUserId,
    voidedAt: record.voidedAt ? instantToIso(record.voidedAt) : null,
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
  row: NewCheckRecordDeviation;
  answers: Omit<NewCheckRecordDeviationAnswer, "deviationId">[];
} {
  return {
    row: { checkRecordId: recordId, note: corrective.note },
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
  recordedAt: Temporal.Instant;
  definition: FormDefinition;
  values: RecordValues;
}): NewCheckRecordReading[] {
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
        checkRecordId: params.recordId,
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
