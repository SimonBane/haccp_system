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
import {
  transactionWithEffects,
  type EffectTransaction,
} from "../../core/db/after-commit.js";
import type { Db, DbClient } from "../../core/db/client.js";
import type {
  CheckRecord,
  NewCheckRecord,
} from "../../core/db/schema/check-records.js";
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
import { publishTodayChanged } from "./today-changed.js";

type ActorScope = {
  organizationId: string;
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

function seenInstant(input: CheckRecordInput): Temporal.Instant | null {
  return input.seenRecordedAt
    ? Temporal.Instant.from(input.seenRecordedAt)
    : null;
}

function unseenRecordError(): ConflictError {
  return new ConflictError("This occurrence already has a record", {
    code: API_ERROR_CODE.CHECK_RECORD_ALREADY_EXISTS,
  });
}

function tellTodayChanged(
  tx: EffectTransaction,
  db: Db,
  organizationId: string,
  record: CheckRecord,
): void {
  publishTodayChanged(tx, db, {
    organizationId,
    locationId: record.locationId,
    date: record.entryDate,
  });
}

/** Writes a record with its readings and deviation, or none of them. */
async function writeWithReadings(
  db: Db,
  organizationId: string,
  write: (tx: DbClient) => Promise<CheckRecord>,
  definition: FormDefinition,
  deviation: RecordCorrective | null,
): Promise<CheckRecordResponse> {
  return transactionWithEffects(db, async (tx) => {
    const record = await write(tx);

    await checkRecordRepository.replaceReadings(
      tx,
      record.id,
      toReadingRows({
        recordId: record.id,
        locationId: record.locationId,
        targetId: record.targetId,
        recordedAt: record.recordedAt,
        definition,
        values: record.values,
      }),
    );

    await checkRecordRepository.replaceDeviation(
      tx,
      record.id,
      deviation ? toDeviationRows(record.id, deviation) : null,
    );

    tellTodayChanged(tx, db, organizationId, record);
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

    const values: NewCheckRecord = {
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
    };

    try {
      return await writeWithReadings(
        db,
        scope.organizationId,
        async (tx) => {
          const record =
            (await checkRecordRepository.insertRecord(tx, values)) ??
            (await checkRecordRepository.updateRecordAnswers(
              tx,
              { occurrenceId: occurrence.id },
              seenInstant(input),
              {
                values: judged.values,
                result: judged.result,
                recordedAt: now,
                recordedByUserId: scope.actorUserId,
              },
            ));

          if (!record) {
            throw unseenRecordError();
          }

          return record;
        },
        occurrence.definition,
        judged.deviation,
      );
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      mapDbMutationError(error, {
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

    const values: NewCheckRecord = {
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
    };

    try {
      return await writeWithReadings(
        db,
        scope.organizationId,
        async (tx) => {
          const record = await checkRecordRepository.insertRecord(tx, values);

          // An entry has no occurrence, so there is no record it could run into.
          if (!record) {
            throw new InternalError("Failed to create check record");
          }

          return record;
        },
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

    return writeWithReadings(
      db,
      scope.organizationId,
      async (tx) => {
        const updated = await checkRecordRepository.updateRecordAnswers(
          tx,
          { recordId: record.id },
          seenInstant(input),
          {
            values: judged.values,
            result: judged.result,
            recordedAt: now,
            recordedByUserId: scope.actorUserId,
          },
        );

        if (!updated) {
          throw unseenRecordError();
        }

        return updated;
      },
      found.definition,
      judged.deviation,
    );
  },

  async remove(
    db: Db,
    scope: ActorScope & { recordId: string },
  ): Promise<CheckRecordResponse> {
    const found = await checkRecordRepository.findRecordForWrite(db, scope);

    if (!found || found.record.voidedAt !== null) {
      throw new NotFoundError("Check record not found");
    }

    return transactionWithEffects(db, async (tx) => {
      const voided = await checkRecordRepository.voidActiveRecord(
        tx,
        found.record.id,
        { voidedAt: currentInstant(), voidedByUserId: scope.actorUserId },
      );

      if (!voided) {
        throw new NotFoundError("Check record not found");
      }

      tellTodayChanged(tx, db, scope.organizationId, voided);
      return toCheckRecordResponse(voided);
    });
  },
};
