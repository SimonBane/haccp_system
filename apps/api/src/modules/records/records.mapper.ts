import {
  deriveRecordDisplayState,
  deriveRecordEntryState,
  deriveRecordResult,
  deriveRecordTiming,
  RECORD_KIND,
  type CheckCategory,
  type RecordCorrective,
  type RecordDetail,
  type RecordItem,
  type RecordResult,
  type TargetKind,
  type UserSummary,
  instantToIso,
} from "@haccp/shared";
import type { RecordCorrectiveRow, RecordRow } from "./records.repository.js";

function toUserSummary(
  id: string | null,
  firstName: string | null,
  lastName: string | null,
): UserSummary | null {
  if (id === null) return null;
  return { id, firstName: firstName ?? "", lastName: lastName ?? "" };
}

export function toCorrectivesByRecord(
  rows: readonly RecordCorrectiveRow[],
): Map<string, RecordCorrective> {
  const byRecord = new Map<string, RecordCorrective>();
  for (const row of rows) {
    const corrective = byRecord.get(row.checkRecordId) ?? {
      answers: [],
      note: row.note,
    };
    if (row.answerId !== null && row.label !== null) {
      corrective.answers.push({ id: row.answerId, label: row.label });
    }
    byRecord.set(row.checkRecordId, corrective);
  }
  return byRecord;
}

function toRecordDetail(
  row: RecordRow,
  corrective: RecordCorrective | null,
): RecordDetail | null {
  if (
    row.recordId === null ||
    row.recordCreatedAt === null ||
    row.recordedAt === null ||
    row.values === null
  ) {
    return null;
  }

  return {
    recordId: row.recordId,
    createdAt: instantToIso(row.recordCreatedAt),
    createdBy: toUserSummary(
      row.createdById,
      row.createdByFirstName,
      row.createdByLastName,
    ),
    recordedAt: instantToIso(row.recordedAt),
    recordedBy: toUserSummary(
      row.recordedById,
      row.recordedByFirstName,
      row.recordedByLastName,
    ),
    voidedAt: row.voidedAt === null ? null : instantToIso(row.voidedAt),
    voidedBy: toUserSummary(
      row.voidedById,
      row.voidedByFirstName,
      row.voidedByLastName,
    ),
    values: row.values,
    corrective,
  };
}

export function toRecordItem(
  row: RecordRow,
  corrective: RecordCorrective | null = null,
): RecordItem {
  const record =
    row.recordId === null || row.recordedAt === null
      ? null
      : { recordedAt: row.recordedAt, voidedAt: row.voidedAt };

  return {
    id: row.rowId,
    kind:
      row.occurrenceId === null ? RECORD_KIND.ON_DEMAND : RECORD_KIND.SCHEDULED,
    occurrenceId: row.occurrenceId,
    checkScheduleId: row.checkScheduleId,
    entryDate: row.entryDate,
    entryTime: row.entryTime,
    availableAt:
      row.availableAt === null ? null : instantToIso(row.availableAt),
    dueAt: row.dueAt === null ? null : instantToIso(row.dueAt),
    title: row.title,
    checkVersionId: row.checkVersionId,
    category: row.category as CheckCategory,
    targetId: row.targetId,
    targetName: row.targetName,
    targetKind: row.targetKind as TargetKind | null,
    area:
      row.targetAreaId !== null && row.targetAreaName !== null
        ? { id: row.targetAreaId, name: row.targetAreaName }
        : null,
    resolvedLimits: row.resolvedLimits,
    roomKey: row.roomKey,
    displayState: deriveRecordDisplayState({ record, dueAt: row.dueAt }),
    recordState: deriveRecordEntryState(record),
    timing: deriveRecordTiming({ record, dueAt: row.dueAt }),
    result: deriveRecordResult(
      row.recordResult === null
        ? null
        : { result: row.recordResult as RecordResult },
    ),
    record: toRecordDetail(row, corrective),
  };
}
