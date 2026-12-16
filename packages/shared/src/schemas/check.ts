import { z } from "zod";
import { formDefinitionSchema } from "./form.js";

export const CHECK_CATEGORY = {
  TEMPERATURE: "temperature",
  CLEANING: "cleaning",
  HYGIENE: "hygiene",
  PEST_CONTROL: "pest_control",
  GOODS_IN: "goods_in",
} as const;

export const CHECK_CATEGORY_VALUES = [
  CHECK_CATEGORY.TEMPERATURE,
  CHECK_CATEGORY.CLEANING,
  CHECK_CATEGORY.HYGIENE,
  CHECK_CATEGORY.PEST_CONTROL,
  CHECK_CATEGORY.GOODS_IN,
] as const;

export const checkCategorySchema = z.enum(CHECK_CATEGORY_VALUES);

export type CheckCategory = z.infer<typeof checkCategorySchema>;

export const CHECK_APPLIES_TO = {
  /** One check per item a schedule picks: equipment, areas and components in any mix. */
  PER_ITEM: "per_item",
  /** One check per time slot, for no item. */
  LOCATION: "location",
} as const;

export const CHECK_APPLIES_TO_VALUES = [
  CHECK_APPLIES_TO.PER_ITEM,
  CHECK_APPLIES_TO.LOCATION,
] as const;

export const checkAppliesToSchema = z.enum(CHECK_APPLIES_TO_VALUES);

export type CheckAppliesTo = z.infer<typeof checkAppliesToSchema>;

export type ScheduleTargetsIssue = "targets_required" | "targets_not_allowed";

/** A per-item check's schedule needs something to check; a whole-location check's schedule covers nothing. */
export function checkScheduleTargets(
  appliesTo: CheckAppliesTo,
  targetCount: number,
): ScheduleTargetsIssue | null {
  if (appliesTo === CHECK_APPLIES_TO.LOCATION) {
    return targetCount === 0 ? null : "targets_not_allowed";
  }
  return targetCount === 0 ? "targets_required" : null;
}

/** Mirrored by the `checks_name_length` check in the database. */
export const CHECK_NAME_MAX_LENGTH = 100;

const checkNameSchema = z.string().trim().min(1).max(CHECK_NAME_MAX_LENGTH);

export const checkFieldsSchema = z.object({
  name: checkNameSchema,
  category: checkCategorySchema,
  appliesTo: checkAppliesToSchema,
  /** Staff can log it from Today whenever it happens. */
  onDemand: z.boolean().default(false),
  definition: formDefinitionSchema,
});

export type CheckFieldsInput = z.infer<typeof checkFieldsSchema>;

export const checkIdParamSchema = z.object({
  checkId: z.uuid(),
});

export const checkVersionResponseSchema = z.object({
  id: z.uuid(),
  checkId: z.uuid(),
  version: z.int().positive(),
  definition: formDefinitionSchema,
  createdAt: z.iso.datetime(),
});

export type CheckVersionResponse = z.infer<typeof checkVersionResponseSchema>;

export const checkDetailsSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  category: checkCategorySchema,
  appliesTo: checkAppliesToSchema,
  onDemand: z.boolean(),
  latestVersion: checkVersionResponseSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type CheckDetails = z.infer<typeof checkDetailsSchema>;

/** What a Today or Records page needs to render answers recorded against one version. */
export const checkVersionSummarySchema = z.object({
  id: z.uuid(),
  checkId: z.uuid(),
  checkName: z.string(),
  category: checkCategorySchema,
  appliesTo: checkAppliesToSchema,
  onDemand: z.boolean(),
  version: z.int().positive(),
  /** When this version was published: the edition date a printed journal shows. */
  publishedAt: z.iso.datetime(),
  definition: formDefinitionSchema,
});

export type CheckVersionSummary = z.infer<typeof checkVersionSummarySchema>;

export const checkVersionSummaryMapSchema = z.record(
  z.uuid(),
  checkVersionSummarySchema,
);

export type CheckVersionSummaryMap = z.infer<
  typeof checkVersionSummaryMapSchema
>;
