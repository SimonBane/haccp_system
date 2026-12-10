import type { TaskTemplateResponse } from "@haccp/shared";
import { sortScheduledTimes, sortWeekdays } from "@haccp/shared";
import type {
  TaskTemplateWithFormRow,
  TemplateTargetRow,
} from "./task-template.repository.js";

export function toTaskTemplateResponse(
  row: TaskTemplateWithFormRow,
  targets: TemplateTargetRow[],
): TaskTemplateResponse {
  const { template } = row;

  return {
    id: template.id,
    locationId: template.locationId,
    formId: template.formId,
    formName: row.formName,
    formCategory: row.formCategory as TaskTemplateResponse["formCategory"],
    weekdays: sortWeekdays(
      template.weekdays as TaskTemplateResponse["weekdays"],
    ),
    scheduledTimes: sortScheduledTimes(template.scheduledTimes),
    targets: targets.map((target) => ({
      targetId: target.targetId,
      targetName: target.targetLabel,
    })),
    completionOpensBeforeMinutes: template.completionOpensBeforeMinutes,
    completionDueAfterMinutes: template.completionDueAfterMinutes,
    createdAt: template.createdAt.toISOString(),
    updatedAt: template.updatedAt.toISOString(),
  };
}

/** Pairs each template with its own targets in one pass over both lists. */
export function toTaskTemplateResponses(
  rows: TaskTemplateWithFormRow[],
  targets: TemplateTargetRow[],
): TaskTemplateResponse[] {
  const targetsByTemplate = new Map<string, TemplateTargetRow[]>();
  for (const target of targets) {
    const list = targetsByTemplate.get(target.taskTemplateId) ?? [];
    list.push(target);
    targetsByTemplate.set(target.taskTemplateId, list);
  }

  return rows.map((row) =>
    toTaskTemplateResponse(row, targetsByTemplate.get(row.template.id) ?? []),
  );
}
