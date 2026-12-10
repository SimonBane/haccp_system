import type { FormDefinition, ItemLimits } from "@haccp/shared";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import { formVersions } from "../../core/db/schema/form-versions.js";
import { forms } from "../../core/db/schema/forms.js";
import { locations } from "../../core/db/schema/locations.js";
import { targets } from "../../core/db/schema/targets.js";
import { taskTemplateTargets } from "../../core/db/schema/task-template-targets.js";
import { taskTemplates } from "../../core/db/schema/task-templates.js";
import {
  parentTargets,
  targetLabelColumns,
  withTargetLabel,
  type TargetAreaColumns,
} from "../targets/target-label.js";

export type TaskTemplateRow = typeof taskTemplates.$inferSelect;

export type TaskTemplateWithFormRow = {
  template: TaskTemplateRow;
  formName: string;
  formCategory: string;
};

export type TemplateTargetRow = {
  taskTemplateId: string;
  targetId: string;
  targetLabel: string;
};

export type FormForTemplateRow = {
  formId: string;
  organizationId: string;
  formName: string;
  formCategory: string;
  appliesTo: string;
  definition: FormDefinition;
};

/** Everything reconciliation needs to know about one active template. */
export type TaskTemplateSourceRow = {
  id: string;
  locationId: string;
  organizationId: string;
  title: string;
  weekdays: string[];
  scheduledTimes: string[];
  completionOpensBeforeMinutes: number;
  completionDueAfterMinutes: number | null;
  createdAt: Date;
  formVersionId: string;
  definition: FormDefinition;
  targets: ({
    targetId: string;
    targetName: string;
    limits: ItemLimits;
  } & TargetAreaColumns)[];
};

const withFormColumns = {
  template: taskTemplates,
  formName: forms.name,
  formCategory: forms.category,
};

export const taskTemplateRepository = {
  async findManyActiveWithFormByLocation(
    db: DbClient,
    locationId: string,
  ): Promise<TaskTemplateWithFormRow[]> {
    return db
      .select(withFormColumns)
      .from(taskTemplates)
      .innerJoin(forms, eq(forms.id, taskTemplates.formId))
      .where(
        and(
          eq(taskTemplates.locationId, locationId),
          isNull(taskTemplates.archivedAt),
        ),
      )
      .orderBy(asc(forms.name), asc(taskTemplates.createdAt));
  },

  async findManyActiveWithFormByFormAndLocation(
    db: DbClient,
    formId: string,
    locationId: string,
  ): Promise<TaskTemplateWithFormRow[]> {
    return db
      .select(withFormColumns)
      .from(taskTemplates)
      .innerJoin(forms, eq(forms.id, taskTemplates.formId))
      .where(
        and(
          eq(taskTemplates.formId, formId),
          eq(taskTemplates.locationId, locationId),
          isNull(taskTemplates.archivedAt),
        ),
      )
      .orderBy(asc(taskTemplates.createdAt));
  },

  async findActiveVersionsByFormAndLocation(
    db: DbClient,
    formId: string,
    locationId: string,
  ): Promise<{ id: string; updatedAt: Date }[]> {
    return db
      .select({ id: taskTemplates.id, updatedAt: taskTemplates.updatedAt })
      .from(taskTemplates)
      .where(
        and(
          eq(taskTemplates.formId, formId),
          eq(taskTemplates.locationId, locationId),
          isNull(taskTemplates.archivedAt),
        ),
      );
  },

  async findActiveWithFormById(
    db: DbClient,
    locationId: string,
    templateId: string,
  ): Promise<TaskTemplateWithFormRow | null> {
    const [row] = await db
      .select(withFormColumns)
      .from(taskTemplates)
      .innerJoin(forms, eq(forms.id, taskTemplates.formId))
      .where(
        and(
          eq(taskTemplates.id, templateId),
          eq(taskTemplates.locationId, locationId),
          isNull(taskTemplates.archivedAt),
        ),
      )
      .limit(1);

    return row ?? null;
  },

  async findTargetsByTemplateIds(
    db: DbClient,
    templateIds: string[],
  ): Promise<TemplateTargetRow[]> {
    if (templateIds.length === 0) return [];

    const rows = await db
      .select({
        taskTemplateId: taskTemplateTargets.taskTemplateId,
        targetId: targets.id,
        ...targetLabelColumns,
      })
      .from(taskTemplateTargets)
      .innerJoin(targets, eq(targets.id, taskTemplateTargets.targetId))
      .leftJoin(parentTargets, eq(parentTargets.id, targets.parentId))
      .where(inArray(taskTemplateTargets.taskTemplateId, templateIds));

    return rows
      .map(withTargetLabel)
      .sort((a, b) => a.targetLabel.localeCompare(b.targetLabel));
  },

  /** The form a template at this location may use: active, in the location's organisation, with its latest definition. */
  /** Shares the form row lock, so a concurrent switch to logging when needed waits for this write or sees it. */
  async lockActiveFormOnDemand(
    db: DbClient,
    formId: string,
  ): Promise<{ onDemand: boolean } | null> {
    const [form] = await db
      .select({ onDemand: forms.onDemand })
      .from(forms)
      .where(and(eq(forms.id, formId), isNull(forms.archivedAt)))
      .for("share");

    return form ?? null;
  },

  async findActiveFormForLocation(
    db: DbClient,
    locationId: string,
    formId: string,
  ): Promise<FormForTemplateRow | null> {
    const [form] = await db
      .select({
        formId: forms.id,
        organizationId: forms.organizationId,
        formName: forms.name,
        formCategory: forms.category,
        appliesTo: forms.appliesTo,
      })
      .from(forms)
      .innerJoin(locations, eq(locations.organizationId, forms.organizationId))
      .where(
        and(
          eq(forms.id, formId),
          eq(locations.id, locationId),
          isNull(forms.archivedAt),
        ),
      )
      .limit(1);

    if (!form) return null;

    const [latest] = await db
      .select({ definition: formVersions.definition })
      .from(formVersions)
      .where(eq(formVersions.formId, formId))
      .orderBy(desc(formVersions.version))
      .limit(1);

    return latest ? { ...form, definition: latest.definition } : null;
  },

  async findActiveTargetIdsAtLocation(
    db: DbClient,
    locationId: string,
    targetIds: string[],
  ): Promise<Set<string>> {
    if (targetIds.length === 0) return new Set();

    const rows = await db
      .select({ id: targets.id })
      .from(targets)
      .where(
        and(
          inArray(targets.id, targetIds),
          eq(targets.locationId, locationId),
          isNull(targets.archivedAt),
        ),
      );

    return new Set(rows.map((row) => row.id));
  },

  async insert(db: DbClient, data: typeof taskTemplates.$inferInsert) {
    const [created] = await db.insert(taskTemplates).values(data).returning();
    return created ?? null;
  },

  async updateActiveByIdAndLocation(
    db: DbClient,
    locationId: string,
    taskTemplateId: string,
    updates: Partial<typeof taskTemplates.$inferInsert>,
  ) {
    const [updated] = await db
      .update(taskTemplates)
      .set(updates)
      .where(
        and(
          eq(taskTemplates.id, taskTemplateId),
          eq(taskTemplates.locationId, locationId),
          isNull(taskTemplates.archivedAt),
        ),
      )
      .returning();

    return updated ?? null;
  },

  async replaceTargets(
    db: DbClient,
    taskTemplateId: string,
    locationId: string,
    targetIds: string[],
  ): Promise<void> {
    await db
      .delete(taskTemplateTargets)
      .where(eq(taskTemplateTargets.taskTemplateId, taskTemplateId));

    if (targetIds.length === 0) return;

    await db
      .insert(taskTemplateTargets)
      .values(
        targetIds.map((targetId) => ({ taskTemplateId, locationId, targetId })),
      );
  },

  async archiveByIdAndLocation(
    db: DbClient,
    locationId: string,
    taskTemplateId: string,
  ) {
    const [archived] = await db
      .update(taskTemplates)
      .set({ archivedAt: new Date() })
      .where(
        and(
          eq(taskTemplates.id, taskTemplateId),
          eq(taskTemplates.locationId, locationId),
          isNull(taskTemplates.archivedAt),
        ),
      )
      .returning({ id: taskTemplates.id });

    return archived ?? null;
  },

  async archiveManyByIdsAndLocation(
    db: DbClient,
    locationId: string,
    taskTemplateIds: string[],
  ): Promise<string[]> {
    if (taskTemplateIds.length === 0) return [];

    const rows = await db
      .update(taskTemplates)
      .set({ archivedAt: new Date() })
      .where(
        and(
          inArray(taskTemplates.id, taskTemplateIds),
          eq(taskTemplates.locationId, locationId),
          isNull(taskTemplates.archivedAt),
        ),
      )
      .returning({ id: taskTemplates.id });

    return rows.map((row) => row.id);
  },

  /** Archived templates and archived targets resolve to nothing, so reconciliation retires their future slots. */
  async findActiveSourcesByIds(
    db: DbClient,
    templateIds: string[],
  ): Promise<TaskTemplateSourceRow[]> {
    if (templateIds.length === 0) return [];

    const templates = await db
      .select({ template: taskTemplates, formName: forms.name })
      .from(taskTemplates)
      .innerJoin(forms, eq(forms.id, taskTemplates.formId))
      .where(
        and(
          inArray(taskTemplates.id, templateIds),
          isNull(taskTemplates.archivedAt),
        ),
      );

    if (templates.length === 0) return [];

    const formIds = [
      ...new Set(templates.map(({ template }) => template.formId)),
    ];

    const [latestVersions, links] = await Promise.all([
      db
        .selectDistinctOn([formVersions.formId], {
          formId: formVersions.formId,
          id: formVersions.id,
          definition: formVersions.definition,
        })
        .from(formVersions)
        .where(inArray(formVersions.formId, formIds))
        .orderBy(formVersions.formId, desc(formVersions.version)),
      db
        .select({
          taskTemplateId: taskTemplateTargets.taskTemplateId,
          targetId: targets.id,
          ...targetLabelColumns,
          limits: targets.limits,
        })
        .from(taskTemplateTargets)
        .innerJoin(targets, eq(targets.id, taskTemplateTargets.targetId))
        .leftJoin(parentTargets, eq(parentTargets.id, targets.parentId))
        .where(
          and(
            inArray(
              taskTemplateTargets.taskTemplateId,
              templates.map(({ template }) => template.id),
            ),
            isNull(targets.archivedAt),
          ),
        ),
    ]);

    const versionByForm = new Map(
      latestVersions.map((version) => [version.formId, version]),
    );
    const linksByTemplate = new Map<string, TaskTemplateSourceRow["targets"]>();
    for (const link of links.map(withTargetLabel)) {
      const list = linksByTemplate.get(link.taskTemplateId) ?? [];
      list.push({
        targetId: link.targetId,
        targetName: link.targetName,
        targetAreaId: link.targetAreaId,
        targetAreaName: link.targetAreaName,
        limits: link.limits,
      });
      linksByTemplate.set(link.taskTemplateId, list);
    }

    return templates.flatMap(({ template, formName }) => {
      const version = versionByForm.get(template.formId);
      if (!version) return [];

      return [
        {
          id: template.id,
          locationId: template.locationId,
          organizationId: template.organizationId,
          title: formName,
          weekdays: template.weekdays,
          scheduledTimes: template.scheduledTimes,
          completionOpensBeforeMinutes: template.completionOpensBeforeMinutes,
          completionDueAfterMinutes: template.completionDueAfterMinutes,
          createdAt: template.createdAt,
          formVersionId: version.id,
          definition: version.definition,
          targets: linksByTemplate.get(template.id) ?? [],
        },
      ];
    });
  },

  async findActiveIdsByOrganization(
    db: DbClient,
    organizationId: string,
  ): Promise<string[]> {
    const rows = await db
      .select({ id: taskTemplates.id })
      .from(taskTemplates)
      .innerJoin(locations, eq(taskTemplates.locationId, locations.id))
      .where(
        and(
          eq(locations.organizationId, organizationId),
          isNull(taskTemplates.archivedAt),
        ),
      );

    return rows.map((row) => row.id);
  },
};
