import {
  API_ERROR_CODE,
  checkTemplateTargets,
  sortScheduledTimes,
  sortWeekdays,
  type CheckBase,
  type CheckListResponse,
  type CheckResponse,
  type CheckScheduleInput,
  type CreateCheckInput,
  type FormAppliesTo,
  type TemplateTargetsIssue,
  type UpdateCheckInput,
} from "@haccp/shared";
import type { Db, DbClient } from "../../core/db/client.js";
import {
  AppError,
  ConflictError,
  InternalError,
  NotFoundError,
  ValidationError,
} from "../../core/errors/app-errors.js";
import { mapDbMutationError } from "../../lib/db-errors.js";
import { toFormResponse } from "../forms/form.mapper.js";
import { formRepository } from "../forms/form.repository.js";
import {
  assertTemplatesFitAppliesTo,
  nameExists,
  publishIfChanged,
} from "../forms/form.rules.js";
import { taskOccurrenceService } from "../task-occurrences/task-occurrence.service.js";
import { toTaskTemplateResponses } from "../task-templates/task-template.mapper.js";
import { taskTemplateRepository } from "../task-templates/task-template.repository.js";

/** A check is org-wide, but a save carries the schedules of one location. */
export type CheckScope = {
  organizationId: string;
  locationId: string;
  timeZone: string;
};

const TARGETS_ISSUE_MESSAGES: Record<TemplateTargetsIssue, string> = {
  targets_required: "Choose at least one item for this form to check",
  targets_not_allowed: "This form is filled in for the whole location",
};

function checkChanged(): ConflictError {
  return new ConflictError(
    "Someone else changed this check; reload it to see their changes",
    { code: API_ERROR_CODE.CHECK_CHANGED },
  );
}

function sameSchedules(
  base: CheckBase["schedules"],
  active: { id: string; updatedAt: Date }[],
): boolean {
  const known = new Map(base.map(({ id, updatedAt }) => [id, updatedAt]));
  return (
    base.length === active.length &&
    active.every(
      ({ id, updatedAt }) => known.get(id) === updatedAt.toISOString(),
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
  appliesTo: FormAppliesTo,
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
  const found = await taskTemplateRepository.findActiveTargetIdsAtLocation(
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
    const issue = checkTemplateTargets(appliesTo, schedule.targets.length);
    if (issue) {
      throw new ValidationError(TARGETS_ISSUE_MESSAGES[issue], { details });
    }
  });
}

/** Leaves the location with exactly these schedules; returns every template written or stopped. */
async function writeSchedules(
  tx: DbClient,
  scope: CheckScope,
  formId: string,
  schedules: CheckScheduleInput[],
  activeIds: string[],
): Promise<string[]> {
  const kept = new Set(schedules.flatMap(({ id }) => (id ? [id] : [])));
  const stopped = await taskTemplateRepository.archiveManyByIdsAndLocation(
    tx,
    scope.locationId,
    activeIds.filter((id) => !kept.has(id)),
  );

  const written: string[] = [];
  for (const schedule of schedules) {
    const columns = scheduleColumns(schedule);
    const row = schedule.id
      ? await taskTemplateRepository.updateActiveByIdAndLocation(
          tx,
          scope.locationId,
          schedule.id,
          columns,
        )
      : await taskTemplateRepository.insert(tx, {
          ...columns,
          formId,
          locationId: scope.locationId,
          organizationId: scope.organizationId,
        });
    if (!row) throw new InternalError("Failed to save schedule");

    await taskTemplateRepository.replaceTargets(
      tx,
      row.id,
      scope.locationId,
      schedule.targets.map((target) => target.targetId),
    );
    written.push(row.id);
  }

  return [...stopped, ...written];
}

async function findCheck(
  tx: DbClient,
  scope: CheckScope,
  formId: string,
): Promise<CheckResponse | null> {
  const found = await formRepository.findActiveWithLatestVersion(
    tx,
    scope.organizationId,
    formId,
  );
  if (!found) return null;

  const rows =
    await taskTemplateRepository.findManyActiveWithFormByFormAndLocation(
      tx,
      formId,
      scope.locationId,
    );
  const targets = await taskTemplateRepository.findTargetsByTemplateIds(
    tx,
    rows.map((row) => row.template.id),
  );

  return {
    form: toFormResponse(found),
    schedules: toTaskTemplateResponses(rows, targets),
  };
}

async function loadCheck(
  tx: DbClient,
  scope: CheckScope,
  formId: string,
): Promise<CheckResponse> {
  const check = await findCheck(tx, scope, formId);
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
      formRepository.findManyActiveWithLatestVersion(db, scope.organizationId),
      taskTemplateRepository.findManyActiveWithFormByLocation(
        db,
        scope.locationId,
      ),
    ]);
    const targets = await taskTemplateRepository.findTargetsByTemplateIds(
      db,
      rows.map((row) => row.template.id),
    );

    const schedulesByForm = new Map<string, CheckResponse["schedules"]>();
    for (const schedule of toTaskTemplateResponses(rows, targets)) {
      const list = schedulesByForm.get(schedule.formId) ?? [];
      list.push(schedule);
      schedulesByForm.set(schedule.formId, list);
    }

    return {
      items: found.map((row) => ({
        form: toFormResponse(row),
        schedules: schedulesByForm.get(row.form.id) ?? [],
      })),
    };
  },

  async get(db: Db, scope: CheckScope, formId: string): Promise<CheckResponse> {
    const check = await findCheck(db, scope, formId);
    if (!check) throw new NotFoundError("Check not found");
    return check;
  },

  /** Archives the check with its schedules; past records keep pointing at it. */
  async delete(db: Db, scope: CheckScope, formId: string): Promise<void> {
    await db.transaction(async (tx) => {
      const archived = await formRepository.archiveActive(
        tx,
        scope.organizationId,
        formId,
      );
      if (!archived) throw new NotFoundError("Check not found");

      await taskOccurrenceService.reconcileTemplateIds(tx, {
        templateIds: await formRepository.archiveActiveTemplatesByForm(
          tx,
          formId,
        ),
        timeZone: scope.timeZone,
      });
    });
  },

  async create(
    db: Db,
    scope: CheckScope,
    input: CreateCheckInput,
  ): Promise<CheckResponse> {
    try {
      return await db.transaction(async (tx) => {
        await assertSchedulesUsable(
          tx,
          scope,
          input.appliesTo,
          input.schedules,
          new Set(),
        );

        const form = await formRepository.insertForm(tx, {
          organizationId: scope.organizationId,
          name: input.name,
          category: input.category,
          appliesTo: input.appliesTo,
          onDemand: input.onDemand,
        });
        if (!form) throw new InternalError("Failed to create form");

        const version = await formRepository.insertVersion(tx, {
          formId: form.id,
          organizationId: scope.organizationId,
          version: 1,
          definition: input.definition,
        });
        if (!version) throw new InternalError("Failed to create form version");

        await taskOccurrenceService.reconcileTemplateIds(tx, {
          templateIds: await writeSchedules(
            tx,
            scope,
            form.id,
            input.schedules,
            [],
          ),
          timeZone: scope.timeZone,
        });

        return loadCheck(tx, scope, form.id);
      });
    } catch (error) {
      mapWriteError(error);
    }
  },

  async update(
    db: Db,
    scope: CheckScope,
    formId: string,
    input: UpdateCheckInput,
  ): Promise<CheckResponse> {
    try {
      return await db.transaction(async (tx) => {
        const current = await formRepository.findActiveWithLatestVersion(
          tx,
          scope.organizationId,
          formId,
          { lock: true },
        );
        if (!current) throw new NotFoundError("Form not found");

        const active =
          await taskTemplateRepository.findActiveVersionsByFormAndLocation(
            tx,
            formId,
            scope.locationId,
          );
        if (
          current.form.updatedAt.toISOString() !== input.base.updatedAt ||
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

        const published = await publishIfChanged(
          tx,
          scope.organizationId,
          current,
          input.definition,
        );

        // A check is either scheduled or logged when needed, so going on-demand stops its schedules everywhere.
        const stoppedEverywhere =
          input.onDemand && !current.form.onDemand
            ? await formRepository.archiveActiveTemplatesByForm(tx, formId)
            : [];

        const written = await writeSchedules(
          tx,
          scope,
          formId,
          input.schedules,
          input.onDemand ? [] : activeIds,
        );

        if (current.form.appliesTo !== input.appliesTo) {
          await assertTemplatesFitAppliesTo(tx, formId, input.appliesTo);
        }

        await formRepository.updateActive(tx, scope.organizationId, formId, {
          name: input.name,
          category: input.category,
          appliesTo: input.appliesTo,
          onDemand: input.onDemand,
        });

        const templateIds = new Set([...stoppedEverywhere, ...written]);
        // Upcoming checks everywhere take a new version or name.
        if (published || current.form.name !== input.name) {
          for (const id of await formRepository.findActiveTemplateIdsByForm(
            tx,
            formId,
          )) {
            templateIds.add(id);
          }
        }
        await taskOccurrenceService.reconcileTemplateIds(tx, {
          templateIds: [...templateIds],
          timeZone: scope.timeZone,
        });

        return loadCheck(tx, scope, formId);
      });
    } catch (error) {
      mapWriteError(error);
    }
  },
};
