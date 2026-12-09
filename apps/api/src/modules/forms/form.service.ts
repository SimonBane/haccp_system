import type {
  CreateFormInput,
  CreateFormVersionInput,
  FormListResponse,
  FormResponse,
  UpdateFormInput,
} from "@haccp/shared";
import type { Db, DbClient } from "../../core/db/client.js";
import {
  AppError,
  InternalError,
  NotFoundError,
} from "../../core/errors/app-errors.js";
import { mapDbMutationError } from "../../lib/db-errors.js";
import { taskOccurrenceService } from "../task-occurrences/task-occurrence.service.js";
import { toFormListItem, toFormResponse } from "./form.mapper.js";
import {
  assertTemplatesFitAppliesTo,
  nameExists,
  publishIfChanged,
} from "./form.rules.js";
import {
  formRepository,
  type FormWithLatestVersion,
} from "./form.repository.js";

async function loadResponse(
  db: DbClient,
  organizationId: string,
  formId: string,
): Promise<FormResponse> {
  const found = await formRepository.findActiveWithLatestVersion(
    db,
    organizationId,
    formId,
  );

  if (!found) {
    throw new InternalError("Form vanished after write");
  }

  return toFormResponse(found);
}

export const formService = {
  async list(db: Db, organizationId: string): Promise<FormListResponse> {
    const rows = await formRepository.findManyActiveWithLatestVersion(
      db,
      organizationId,
    );
    const counts = await formRepository.countActiveTemplatesByForm(
      db,
      rows.map((row) => row.form.id),
    );
    return {
      items: rows.map((row) =>
        toFormListItem(row, counts.get(row.form.id) ?? 0),
      ),
    };
  },

  async get(
    db: Db,
    organizationId: string,
    formId: string,
  ): Promise<FormResponse> {
    const found = await formRepository.findActiveWithLatestVersion(
      db,
      organizationId,
      formId,
    );

    if (!found) {
      throw new NotFoundError("Form not found");
    }

    return toFormResponse(found);
  },

  async create(
    db: Db,
    organizationId: string,
    input: CreateFormInput,
  ): Promise<FormResponse> {
    try {
      return await db.transaction(async (tx) => {
        const form = await formRepository.insertForm(tx, {
          organizationId,
          name: input.name,
          category: input.category,
          appliesTo: input.appliesTo,
          onDemand: input.onDemand,
        });
        if (!form) throw new InternalError("Failed to create form");

        const version = await formRepository.insertVersion(tx, {
          formId: form.id,
          organizationId,
          version: 1,
          definition: input.definition,
        });
        if (!version) throw new InternalError("Failed to create form version");

        return toFormResponse({ form, latestVersion: version });
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      mapDbMutationError(error, { unique: nameExists });
    }
  },

  async update(
    db: Db,
    organizationId: string,
    timeZone: string,
    formId: string,
    input: UpdateFormInput,
  ): Promise<FormResponse> {
    try {
      return await db.transaction(async (tx) => {
        const current = await formRepository.findActiveWithLatestVersion(
          tx,
          organizationId,
          formId,
          { lock: true },
        );

        if (!current) {
          throw new NotFoundError("Form not found");
        }

        // A check is either scheduled or logged when needed, so going on-demand retires its schedules.
        const retiredTemplateIds =
          input.onDemand === true && !current.form.onDemand
            ? await formRepository.archiveActiveTemplatesByForm(tx, formId)
            : [];

        if (current.form.appliesTo !== input.appliesTo) {
          await assertTemplatesFitAppliesTo(tx, formId, input.appliesTo);
        }

        await formRepository.updateActive(tx, organizationId, formId, {
          name: input.name,
          category: input.category,
          appliesTo: input.appliesTo,
          onDemand: input.onDemand ?? current.form.onDemand,
        });

        if (retiredTemplateIds.length > 0) {
          await taskOccurrenceService.reconcileTemplateIds(tx, {
            templateIds: retiredTemplateIds,
            timeZone,
          });
        }

        // Tasks are named after their form, so upcoming checks take the new name.
        if (current.form.name !== input.name) {
          await taskOccurrenceService.reconcileTemplateIds(tx, {
            templateIds: await formRepository.findActiveTemplateIdsByForm(
              tx,
              formId,
            ),
            timeZone,
          });
        }

        return loadResponse(tx, organizationId, formId);
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      mapDbMutationError(error, { unique: nameExists });
    }
  },

  /** Publishes the next version; upcoming occurrences move to it. */
  async createVersion(
    db: Db,
    organizationId: string,
    timeZone: string,
    formId: string,
    input: CreateFormVersionInput,
  ): Promise<FormResponse> {
    return db.transaction(async (tx) => {
      const current: FormWithLatestVersion | null =
        await formRepository.findActiveWithLatestVersion(
          tx,
          organizationId,
          formId,
          { lock: true },
        );

      if (!current) {
        throw new NotFoundError("Form not found");
      }

      if (
        !(await publishIfChanged(tx, organizationId, current, input.definition))
      ) {
        return toFormResponse(current);
      }

      await formRepository.updateActive(tx, organizationId, formId, {
        updatedAt: new Date(),
      });

      const templateIds = await formRepository.findActiveTemplateIdsByForm(
        tx,
        formId,
      );
      await taskOccurrenceService.reconcileTemplateIds(tx, {
        templateIds,
        timeZone,
      });

      return loadResponse(tx, organizationId, formId);
    });
  },

  /** Archives the form with its schedules; past records keep pointing at it. */
  async delete(
    db: Db,
    organizationId: string,
    timeZone: string,
    formId: string,
  ): Promise<void> {
    await db.transaction(async (tx) => {
      const archived = await formRepository.archiveActive(
        tx,
        organizationId,
        formId,
      );

      if (!archived) {
        throw new NotFoundError("Form not found");
      }

      await taskOccurrenceService.reconcileTemplateIds(tx, {
        templateIds: await formRepository.archiveActiveTemplatesByForm(
          tx,
          formId,
        ),
        timeZone,
      });
    });
  },
};
