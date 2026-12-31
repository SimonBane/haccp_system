import {
  API_ERROR_CODE,
  scheduleTargetsIssue,
  sortScheduledTimes,
  sortWeekdays,
  type CheckBase,
  type CheckListResponse,
  type CheckResponse,
  type CheckScheduleInput,
  type ReminderInput,
  type CreateCheckInput,
  type CheckAppliesTo,
  type ScheduleTargetsIssue,
  type UpdateCheckInput,
  instantToIso,
} from "@haccp/shared";
import { transactionWithEffects } from "../../core/db/after-commit.js";
import type { Db, DbClient } from "../../core/db/client.js";
import {
  AppError,
  ConflictError,
  InternalError,
  NotFoundError,
  ValidationError,
} from "../../core/errors/app-errors.js";
import { mapDbMutationError } from "../../lib/db-errors.js";
import { toCheckDetails } from "./check.mapper.js";
import { checkRepository } from "./check.repository.js";
import { nameExists, publishIfChanged } from "./check.rules.js";
import { checkOccurrenceService } from "../check-occurrences/check-occurrence.service.js";
import { toCheckScheduleResponses } from "../check-schedules/check-schedule.mapper.js";
import { checkScheduleRepository } from "../check-schedules/check-schedule.repository.js";
import { reminderRepository } from "../reminders/reminder.repository.js";
import { publishTodayChanged } from "../today/today-changed.js";
import type { LocationScope } from "../../types.js";

export type CheckScope = LocationScope & { timeZone: string };

const TARGETS_ISSUE_MESSAGES: Record<ScheduleTargetsIssue, string> = {
  targets_required: "Choose at least one item for this check to check",
  targets_not_allowed: "This check is filled in for the whole location",
};

function checkChanged(): ConflictError {
  return new ConflictError(
    "Someone else changed this check; reload it to see their changes",
    { code: API_ERROR_CODE.CHECK_CHANGED },
  );
}

function sameSchedules(
  base: CheckBase["schedules"],
  active: { id: string; updatedAt: Temporal.Instant }[],
): boolean {
  const known = new Map(base.map(({ id, updatedAt }) => [id, updatedAt]));
  return (
    base.length === active.length &&
    active.every(
      ({ id, updatedAt }) => known.get(id) === instantToIso(updatedAt),
    )
  );
}

function scheduleColumns(schedule: CheckScheduleInput) {
  return {
    weekdays: sortWeekdays(schedule.weekdays),
    scheduledTimes: sortScheduledTimes(schedule.scheduledTimes),
    completionOpensBeforeMinutes: schedule.completionOpensBeforeMinutes,
    completionDueAfterMinutes: schedule.completionDueAfterMinutes,
  };
}

/** Everything is checked before the first write, so a refused schedule names its place in the draft. */
async function assertSchedulesUsable(
  tx: DbClient,
  scope: CheckScope,
  appliesTo: CheckAppliesTo,
  schedules: CheckScheduleInput[],
  activeIds: ReadonlySet<string>,
): Promise<void> {
  const targetIds = [
    ...new Set(
      schedules.flatMap((schedule) =>
        schedule.targets.map((target) => target.targetId),
      ),
    ),
  ];
  const found = await checkScheduleRepository.findActiveTargetIdsAtLocation(
    tx,
    scope.locationId,
    targetIds,
  );

  schedules.forEach((schedule, scheduleIndex) => {
    const details = { scheduleIndex };
    if (schedule.id && !activeIds.has(schedule.id)) {
      throw new NotFoundError("Schedule not found", { details });
    }
    if (schedule.targets.some((target) => !found.has(target.targetId))) {
      throw new NotFoundError("Equipment or area not found", { details });
    }
    const issue = scheduleTargetsIssue(appliesTo, schedule.targets.length);
    if (issue) {
      throw new ValidationError(TARGETS_ISSUE_MESSAGES[issue], { details });
    }
  });
}

/** Leaves the location with exactly these schedules; returns every schedule written or stopped. */
async function writeSchedules(
  tx: DbClient,
  scope: CheckScope,
  checkId: string,
  schedules: CheckScheduleInput[],
  activeIds: string[],
): Promise<string[]> {
  const kept = new Set(schedules.flatMap(({ id }) => (id ? [id] : [])));
  const stopped = await checkScheduleRepository.archiveManyByIdsAndLocation(
    tx,
    scope.locationId,
    activeIds.filter((id) => !kept.has(id)),
  );

  const written: string[] = [];
  for (const schedule of schedules) {
    const columns = scheduleColumns(schedule);
    const row = schedule.id
      ? await checkScheduleRepository.updateActiveByIdAndLocation(
          tx,
          scope.locationId,
          schedule.id,
          columns,
        )
      : await checkScheduleRepository.insert(tx, {
          ...columns,
          checkId,
          locationId: scope.locationId,
        });
    if (!row) throw new InternalError("Failed to save schedule");

    await checkScheduleRepository.replaceTargets(
      tx,
      row.id,
      scope.locationId,
      schedule.targets.map((target) => target.targetId),
    );
    written.push(row.id);
  }

  return [...stopped, ...written];
}

async function writeReminders(
  tx: DbClient,
  { organizationId, locationId }: CheckScope,
  checkId: string,
  reminders: ReminderInput[],
): Promise<void> {
  await reminderRepository.syncForCheck(
    tx,
    { organizationId, locationId, checkId },
    reminders.map(({ offsetMinutes }) => offsetMinutes),
  );
}

async function findCheck(
  tx: DbClient,
  scope: CheckScope,
  checkId: string,
): Promise<CheckResponse | null> {
  const found = await checkRepository.findActiveWithLatestVersion(
    tx,
    scope.locationId,
    checkId,
  );
  if (!found) return null;

  const rows =
    await checkScheduleRepository.findManyActiveWithCheckByCheckAndLocation(
      tx,
      checkId,
      scope.locationId,
    );
  const [targets, reminders] = await Promise.all([
    checkScheduleRepository.findTargetsByScheduleIds(
      tx,
      rows.map((row) => row.schedule.id),
    ),
    reminderRepository.findByCheckIds(tx, [checkId]),
  ]);

  return {
    check: toCheckDetails(found),
    schedules: toCheckScheduleResponses(rows, targets),
    reminders: reminders.map(({ offsetMinutes }) => ({ offsetMinutes })),
  };
}

async function loadCheck(
  tx: DbClient,
  scope: CheckScope,
  checkId: string,
): Promise<CheckResponse> {
  const check = await findCheck(tx, scope, checkId);
  if (!check) throw new InternalError("Check vanished after write");
  return check;
}

function mapWriteError(error: unknown): never {
  if (error instanceof AppError) throw error;
  mapDbMutationError(error, {
    unique: nameExists,
    foreignKey: () => new NotFoundError("Equipment or area not found"),
  });
}

/** A check and its schedules at one location, saved together or not at all. */
export const checkService = {
  async list(db: Db, scope: CheckScope): Promise<CheckListResponse> {
    const [found, rows] = await Promise.all([
      checkRepository.findManyActiveWithLatestVersion(db, scope.locationId),
      checkScheduleRepository.findManyActiveWithCheckByLocation(
        db,
        scope.locationId,
      ),
    ]);
    const [targets, reminders] = await Promise.all([
      checkScheduleRepository.findTargetsByScheduleIds(
        db,
        rows.map((row) => row.schedule.id),
      ),
      reminderRepository.findByCheckIds(
        db,
        found.map((row) => row.check.id),
      ),
    ]);

    const schedulesByCheck = new Map<string, CheckResponse["schedules"]>();
    for (const schedule of toCheckScheduleResponses(rows, targets)) {
      const list = schedulesByCheck.get(schedule.checkId) ?? [];
      list.push(schedule);
      schedulesByCheck.set(schedule.checkId, list);
    }

    const remindersByCheck = new Map<string, CheckResponse["reminders"]>();
    for (const { checkId, offsetMinutes } of reminders) {
      const list = remindersByCheck.get(checkId) ?? [];
      list.push({ offsetMinutes });
      remindersByCheck.set(checkId, list);
    }

    return {
      items: found.map((row) => ({
        check: toCheckDetails(row),
        schedules: schedulesByCheck.get(row.check.id) ?? [],
        reminders: remindersByCheck.get(row.check.id) ?? [],
      })),
    };
  },

  async get(
    db: Db,
    scope: CheckScope,
    checkId: string,
  ): Promise<CheckResponse> {
    const check = await findCheck(db, scope, checkId);
    if (!check) throw new NotFoundError("Check not found");
    return check;
  },

  /** Archives the check with its schedules; past records keep pointing at it. */
  async delete(db: Db, scope: CheckScope, checkId: string): Promise<void> {
    await transactionWithEffects(db, async (tx) => {
      const archived = await checkRepository.archiveActive(
        tx,
        scope.locationId,
        checkId,
      );
      if (!archived) throw new NotFoundError("Check not found");

      // The check is only archived, so the database's cascade never runs.
      await writeReminders(tx, scope, checkId, []);

      await checkOccurrenceService.reconcileScheduleIds(tx, {
        scheduleIds: await checkRepository.archiveActiveSchedulesByCheck(
          tx,
          checkId,
        ),
        timeZone: scope.timeZone,
      });
      publishTodayChanged(tx, scope);
    });
  },

  async create(
    db: Db,
    scope: CheckScope,
    input: CreateCheckInput,
  ): Promise<CheckResponse> {
    try {
      return await transactionWithEffects(db, async (tx) => {
        await assertSchedulesUsable(
          tx,
          scope,
          input.appliesTo,
          input.schedules,
          new Set(),
        );

        const check = await checkRepository.insertCheck(tx, {
          locationId: scope.locationId,
          name: input.name,
          category: input.category,
          appliesTo: input.appliesTo,
          onDemand: input.onDemand,
        });
        if (!check) throw new InternalError("Failed to create check");

        const version = await checkRepository.insertVersion(tx, {
          checkId: check.id,
          locationId: scope.locationId,
          version: 1,
          definition: input.definition,
        });
        if (!version) throw new InternalError("Failed to create check version");

        await checkOccurrenceService.reconcileScheduleIds(tx, {
          scheduleIds: await writeSchedules(
            tx,
            scope,
            check.id,
            input.schedules,
            [],
          ),
          timeZone: scope.timeZone,
        });
        await writeReminders(tx, scope, check.id, input.reminders);

        publishTodayChanged(tx, scope);
        return loadCheck(tx, scope, check.id);
      });
    } catch (error) {
      mapWriteError(error);
    }
  },

  async update(
    db: Db,
    scope: CheckScope,
    checkId: string,
    input: UpdateCheckInput,
  ): Promise<CheckResponse> {
    try {
      return await transactionWithEffects(db, async (tx) => {
        const current = await checkRepository.findActiveWithLatestVersion(
          tx,
          scope.locationId,
          checkId,
          { lock: true },
        );
        if (!current) throw new NotFoundError("Check not found");

        const active =
          await checkScheduleRepository.findActiveVersionsByCheckAndLocation(
            tx,
            checkId,
            scope.locationId,
          );
        if (
          instantToIso(current.check.updatedAt) !== input.base.updatedAt ||
          !sameSchedules(input.base.schedules, active)
        ) {
          throw checkChanged();
        }

        const activeIds = active.map(({ id }) => id);
        await assertSchedulesUsable(
          tx,
          scope,
          input.appliesTo,
          input.schedules,
          new Set(activeIds),
        );

        const published = await publishIfChanged(tx, current, input.definition);

        // A check is either scheduled or logged when needed, so going on-demand stops its schedules.
        const stopped =
          input.onDemand && !current.check.onDemand
            ? await checkRepository.archiveActiveSchedulesByCheck(tx, checkId)
            : [];

        const written = await writeSchedules(
          tx,
          scope,
          checkId,
          input.schedules,
          input.onDemand ? [] : activeIds,
        );

        const reminders = input.schedules.length > 0 ? input.reminders : [];
        if (reminders) await writeReminders(tx, scope, checkId, reminders);

        await checkRepository.updateActive(tx, scope.locationId, checkId, {
          name: input.name,
          category: input.category,
          appliesTo: input.appliesTo,
          onDemand: input.onDemand,
        });

        const scheduleIds = new Set([...stopped, ...written]);
        // Upcoming checks take a new version or name.
        if (published || current.check.name !== input.name) {
          for (const id of await checkRepository.findActiveScheduleIdsByCheck(
            tx,
            checkId,
          )) {
            scheduleIds.add(id);
          }
        }
        await checkOccurrenceService.reconcileScheduleIds(tx, {
          scheduleIds: [...scheduleIds],
          timeZone: scope.timeZone,
        });

        publishTodayChanged(tx, scope);
        return loadCheck(tx, scope, checkId);
      });
    } catch (error) {
      mapWriteError(error);
    }
  },
};
