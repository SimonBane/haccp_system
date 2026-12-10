import type {
  CreateTaskTemplateInput,
  FormAppliesTo,
  TaskTemplateListResponse,
  TaskTemplateResponse,
  TemplateTargetsIssue,
  UpdateTaskTemplateInput,
} from "@haccp/shared";
import {
  API_ERROR_CODE,
  checkTemplateTargets,
  sortScheduledTimes,
  sortWeekdays,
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
import { taskOccurrenceService } from "../task-occurrences/task-occurrence.service.js";
import {
  toTaskTemplateResponse,
  toTaskTemplateResponses,
} from "./task-template.mapper.js";
import {
  taskTemplateRepository,
  type FormForTemplateRow,
} from "./task-template.repository.js";

type TemplateInput = CreateTaskTemplateInput | UpdateTaskTemplateInput;

export const TARGETS_ISSUE_MESSAGES: Record<TemplateTargetsIssue, string> = {
  targets_required: "Choose at least one item for this form to check",
  targets_not_allowed: "This form is filled in for the whole location",
};

async function assertInputUsable(
  db: DbClient,
  locationId: string,
  input: TemplateInput,
): Promise<FormForTemplateRow> {
  const form = await taskTemplateRepository.findActiveFormForLocation(
    db,
    locationId,
    input.formId,
  );

  if (!form) {
    throw new NotFoundError("Form not found");
  }

  const targetIds = input.targets.map((target) => target.targetId);
  const found = await taskTemplateRepository.findActiveTargetIdsAtLocation(
    db,
    locationId,
    targetIds,
  );

  if (targetIds.some((id) => !found.has(id))) {
    throw new NotFoundError("Equipment or area not found");
  }

  const issue = checkTemplateTargets(
    form.appliesTo as FormAppliesTo,
    targetIds.length,
  );
  if (issue) {
    throw new ValidationError(TARGETS_ISSUE_MESSAGES[issue]);
  }

  return form;
}

/** A check logged when needed has no schedule; the lock keeps that true against a concurrent switch. */
async function assertFormSchedulable(
  tx: DbClient,
  formId: string,
): Promise<void> {
  const form = await taskTemplateRepository.lockActiveFormOnDemand(tx, formId);

  if (!form) {
    throw new NotFoundError("Form not found");
  }

  if (form.onDemand) {
    throw new ConflictError(
      "This form is logged when needed, so it has no schedule",
      { code: API_ERROR_CODE.FORM_ON_DEMAND },
    );
  }
}

function templateColumns(input: TemplateInput) {
  return {
    formId: input.formId,
    weekdays: sortWeekdays(input.weekdays),
    scheduledTimes: sortScheduledTimes(input.scheduledTimes),
    completionOpensBeforeMinutes: input.completionOpensBeforeMinutes,
    completionDueAfterMinutes: input.completionDueAfterMinutes,
  };
}

async function loadResponse(
  db: DbClient,
  locationId: string,
  templateId: string,
): Promise<TaskTemplateResponse> {
  const row = await taskTemplateRepository.findActiveWithFormById(
    db,
    locationId,
    templateId,
  );

  if (!row) {
    throw new InternalError("Task template vanished after write");
  }

  const targets = await taskTemplateRepository.findTargetsByTemplateIds(db, [
    templateId,
  ]);

  return toTaskTemplateResponse(row, targets);
}

function mapWriteError(error: unknown): never {
  if (error instanceof AppError) throw error;
  mapDbMutationError(error, {
    foreignKey: () => new NotFoundError("Form, equipment or area not found"),
  });
}

export const taskTemplateService = {
  async list(db: Db, locationId: string): Promise<TaskTemplateListResponse> {
    const rows = await taskTemplateRepository.findManyActiveWithFormByLocation(
      db,
      locationId,
    );
    const targets = await taskTemplateRepository.findTargetsByTemplateIds(
      db,
      rows.map((row) => row.template.id),
    );

    return { items: toTaskTemplateResponses(rows, targets) };
  },

  async create(
    db: Db,
    locationId: string,
    input: CreateTaskTemplateInput,
  ): Promise<TaskTemplateResponse> {
    const form = await assertInputUsable(db, locationId, input);

    try {
      return await db.transaction(async (tx) => {
        await assertFormSchedulable(tx, input.formId);

        const created = await taskTemplateRepository.insert(tx, {
          locationId,
          organizationId: form.organizationId,
          ...templateColumns(input),
        });

        if (!created) {
          throw new InternalError("Failed to create task template");
        }

        await taskTemplateRepository.replaceTargets(
          tx,
          created.id,
          locationId,
          input.targets.map((target) => target.targetId),
        );
        await taskOccurrenceService.reconcileTemplate(
          tx,
          locationId,
          created.id,
        );

        return loadResponse(tx, locationId, created.id);
      });
    } catch (error) {
      mapWriteError(error);
    }
  },

  async update(
    db: Db,
    locationId: string,
    taskTemplateId: string,
    input: UpdateTaskTemplateInput,
  ): Promise<TaskTemplateResponse> {
    await assertInputUsable(db, locationId, input);

    try {
      return await db.transaction(async (tx) => {
        await assertFormSchedulable(tx, input.formId);

        const updated =
          await taskTemplateRepository.updateActiveByIdAndLocation(
            tx,
            locationId,
            taskTemplateId,
            templateColumns(input),
          );

        if (!updated) {
          throw new NotFoundError("Task template not found");
        }

        await taskTemplateRepository.replaceTargets(
          tx,
          taskTemplateId,
          locationId,
          input.targets.map((target) => target.targetId),
        );
        await taskOccurrenceService.reconcileTemplate(
          tx,
          locationId,
          taskTemplateId,
        );

        return loadResponse(tx, locationId, taskTemplateId);
      });
    } catch (error) {
      mapWriteError(error);
    }
  },

  async delete(
    db: Db,
    locationId: string,
    taskTemplateId: string,
  ): Promise<void> {
    await db.transaction(async (tx) => {
      const archived = await taskTemplateRepository.archiveByIdAndLocation(
        tx,
        locationId,
        taskTemplateId,
      );

      if (!archived) {
        throw new NotFoundError("Task template not found");
      }

      // An archived template resolves no source, so its future unrecorded occurrences are deleted.
      await taskOccurrenceService.reconcileTemplate(
        tx,
        locationId,
        taskTemplateId,
      );
    });
  },
};
