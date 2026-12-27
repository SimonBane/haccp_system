import type {
  CorrectiveIssue,
  EvaluatedAnswers,
  FormDefinition,
  OnDemandRecordInput,
  RecordCorrective,
  ResolvedLimits,
  CheckRecordInput,
  CheckRecordResponse,
} from "@haccp/shared";
import {
  API_ERROR_CODE,
  buildAnswerSchema,
  evaluateAnswers,
  CHECK_APPLIES_TO,
  isEntryInFuture,
  resolveCorrective,
  resolveLimits,
  currentInstant,
  isBefore,
} from "@haccp/shared";
import type { Db } from "../../core/db/client.js";
import type { NewCheckRecord } from "../../core/db/schema/check-records.js";
import {
  AppError,
  ConflictError,
  InternalError,
  NotFoundError,
  ValidationError,
} from "../../core/errors/app-errors.js";
import { mapDbMutationError } from "../../lib/db-errors.js";
import { checkRepository } from "../checks/check.repository.js";
import {
  targetRepository,
  type TargetItemRow,
} from "../targets/target.repository.js";
import {
  toDeviationRows,
  toReadingRows,
  toCheckRecordResponse,
} from "./check-record.mapper.js";
import { checkRecordRepository } from "./check-record.repository.js";

type ActorScope = {
  locationId: string;
  actorUserId: string;
};

type JudgedAnswers = EvaluatedAnswers & {
  /** Null unless the record fails. */
  deviation: RecordCorrective | null;
};

const CORRECTIVE_ISSUE_MESSAGE: Record<CorrectiveIssue, string> = {
  not_asked: "This check does not take a corrective action",
  unknown_answer: "A corrective answer is not one of this check's answers",
  single_answer_only: "This check takes a single corrective answer",
  note_not_allowed: "This check does not take a corrective note",
  required: "A corrective action is required when a check fails",
};

function assertOpened(
  availableAt: Temporal.Instant | null,
  now: Temporal.Instant,
): void {
  if (availableAt !== null && isBefore(now, availableAt)) {
    throw new ValidationError("This check is not open for completion yet");
  }
}

function assertNotInFuture(
  entry: { entryDate: string; entryTime: string },
  now: Temporal.Instant,
  timeZone: string,
): void {
  if (isEntryInFuture(entry.entryDate, entry.entryTime, now, timeZone)) {
    throw new ValidationError("An entry cannot be in the future");
  }
}

/**
 * Validates against the record's own check version and judges with the limits it was
 * created with — never the check's current version — so a record means what it meant then.
 */
function judgeAnswers(
  context: { definition: FormDefinition; resolvedLimits: ResolvedLimits },
  input: CheckRecordInput,
): JudgedAnswers {
  const answers = buildAnswerSchema(context.definition).parse(input.values);
  const evaluated = evaluateAnswers(
    context.definition,
    context.resolvedLimits,
    answers,
  );

  if (evaluated.result !== "fail") {
    return { ...evaluated, deviation: null };
  }

  const corrective = resolveCorrective(context.definition, {
    answerIds: input.correctiveAnswerIds ?? [],
    note: input.correctiveNote ?? "",
  });

  if (corrective.issue) {
    throw new ValidationError(CORRECTIVE_ISSUE_MESSAGE[corrective.issue]);
  }

  return {
    ...evaluated,
    deviation: { answers: corrective.answers, note: corrective.note },
  };
}

async function insertWithReadings(
  db: Db,
  values: NewCheckRecord,
  recordedAt: Temporal.Instant,
  definition: FormDefinition,
  deviation: RecordCorrective | null,
): Promise<CheckRecordResponse> {
  return db.transaction(async (tx) => {
    const record = await checkRecordRepository.insertRecord(tx, values);

    if (!record) {
      throw new InternalError("Failed to create check record");
    }

    await checkRecordRepository.replaceReadings(
      tx,
      record.id,
      toReadingRows({
        recordId: record.id,
        locationId: record.locationId,
        targetId: record.targetId,
        recordedAt,
        definition,
        values: record.values,
      }),
    );

    await checkRecordRepository.replaceDeviation(
      tx,
      record.id,
      deviation ? toDeviationRows(record.id, deviation) : null,
    );

    return toCheckRecordResponse(record, deviation);
  });
}

export const checkRecordService = {
  async create(
    db: Db,
    scope: ActorScope & { occurrenceId: string },
    input: CheckRecordInput,
  ): Promise<CheckRecordResponse> {
    const now = currentInstant();

    const occurrence = await checkRecordRepository.findOccurrenceForRecording(
      db,
      scope,
    );

    if (!occurrence) {
      throw new NotFoundError("Check occurrence not found");
    }

    assertOpened(occurrence.availableAt, now);
    const judged = judgeAnswers(occurrence, input);

    try {
      return await insertWithReadings(
        db,
        {
          locationId: occurrence.locationId,
          checkScheduleId: occurrence.checkScheduleId,
          occurrenceId: occurrence.id,
          title: occurrence.title,
          checkVersionId: occurrence.checkVersionId,
          targetId: occurrence.targetId,
          targetName: occurrence.targetName,
          targetAreaId: occurrence.targetAreaId,
          targetAreaName: occurrence.targetAreaName,
          resolvedLimits: occurrence.resolvedLimits,
          entryDate: occurrence.occurrenceDate,
          entryTime: occurrence.scheduledTime,
          values: judged.values,
          result: judged.result,
          createdByUserId: scope.actorUserId,
          recordedAt: now,
          recordedByUserId: scope.actorUserId,
        },
        now,
        occurrence.definition,
        judged.deviation,
      );
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      mapDbMutationError(error, {
        unique: () =>
          new ConflictError("This occurrence already has a record", {
            code: API_ERROR_CODE.CHECK_RECORD_ALREADY_EXISTS,
          }),
        foreignKey: () => new NotFoundError("Check occurrence not found"),
      });
    }
  },

  async createOnDemand(
    db: Db,
    scope: ActorScope & {
      checkId: string;
      timeZone: string;
    },
    input: OnDemandRecordInput,
  ): Promise<CheckRecordResponse> {
    const now = currentInstant();

    const found = await checkRepository.findActiveWithLatestVersion(
      db,
      scope.locationId,
      scope.checkId,
    );

    if (!found || !found.check.onDemand) {
      throw new NotFoundError("Check not found");
    }

    const { check, latestVersion } = found;

    if (latestVersion.id !== input.checkVersionId) {
      throw new ConflictError("The check has changed since it was opened", {
        code: API_ERROR_CODE.CHECK_VERSION_CHANGED,
      });
    }

    let item: TargetItemRow | null = null;
    if (check.appliesTo === CHECK_APPLIES_TO.PER_ITEM) {
      item = input.targetId
        ? await targetRepository.findActiveItem(
            db,
            scope.locationId,
            input.targetId,
          )
        : null;
      if (!item) {
        throw new NotFoundError("Item not found at this location");
      }
    } else if (input.targetId !== null) {
      throw new ValidationError("This check is not recorded per item");
    }

    assertNotInFuture(input, now, scope.timeZone);

    const resolvedLimits = resolveLimits(
      latestVersion.definition,
      item?.limits,
    );
    const judged = judgeAnswers(
      { definition: latestVersion.definition, resolvedLimits },
      input,
    );

    try {
      return await insertWithReadings(
        db,
        {
          locationId: scope.locationId,
          checkScheduleId: null,
          occurrenceId: null,
          title: check.name,
          checkVersionId: latestVersion.id,
          targetId: item?.targetId ?? null,
          targetName: item?.targetName ?? null,
          targetAreaId: item?.targetAreaId ?? null,
          targetAreaName: item?.targetAreaName ?? null,
          resolvedLimits,
          entryDate: input.entryDate,
          entryTime: input.entryTime,
          values: judged.values,
          result: judged.result,
          createdByUserId: scope.actorUserId,
          recordedAt: now,
          recordedByUserId: scope.actorUserId,
        },
        now,
        latestVersion.definition,
        judged.deviation,
      );
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      mapDbMutationError(error, {
        foreignKey: () => new NotFoundError("Item not found at this location"),
      });
    }
  },

  async update(
    db: Db,
    scope: ActorScope & { recordId: string },
    input: CheckRecordInput,
  ): Promise<CheckRecordResponse> {
    const now = currentInstant();

    const found = await checkRecordRepository.findRecordForWrite(db, scope);

    if (!found) {
      throw new NotFoundError("Check record not found");
    }

    const { record } = found;

    assertOpened(found.availableAt, now);
    const judged = judgeAnswers(
      { definition: found.definition, resolvedLimits: record.resolvedLimits },
      input,
    );

    return db.transaction(async (tx) => {
      const updated = await checkRecordRepository.updateRecordAnswers(
        tx,
        record.id,
        {
          values: judged.values,
          result: judged.result,
          recordedAt: now,
          recordedByUserId: scope.actorUserId,
        },
      );

      if (!updated) {
        throw new InternalError("Failed to update check record");
      }

      await checkRecordRepository.replaceReadings(
        tx,
        updated.id,
        toReadingRows({
          recordId: updated.id,
          locationId: updated.locationId,
          targetId: updated.targetId,
          recordedAt: now,
          definition: found.definition,
          values: judged.values,
        }),
      );

      await checkRecordRepository.replaceDeviation(
        tx,
        updated.id,
        judged.deviation ? toDeviationRows(updated.id, judged.deviation) : null,
      );

      return toCheckRecordResponse(updated, judged.deviation);
    });
  },

  async remove(
    db: Db,
    scope: ActorScope & { recordId: string },
  ): Promise<CheckRecordResponse> {
    const found = await checkRecordRepository.findRecordForWrite(db, scope);

    if (!found || found.record.voidedAt !== null) {
      throw new NotFoundError("Check record not found");
    }

    const voided = await checkRecordRepository.voidActiveRecord(
      db,
      found.record.id,
      { voidedAt: currentInstant(), voidedByUserId: scope.actorUserId },
    );

    if (!voided) {
      throw new NotFoundError("Check record not found");
    }

    return toCheckRecordResponse(voided);
  },
};
