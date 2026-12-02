import { targetArea, targetDisplayName } from "@haccp/shared";
import { alias } from "drizzle-orm/pg-core";
import { targets } from "../../core/db/schema/targets.js";

/** Left-join on `targets.parentId` so a component can be labelled with its area. */
export const parentTargets = alias(targets, "parent_targets");

export const targetLabelColumns = {
  targetName: targets.name,
  targetKind: targets.kind,
  parentId: parentTargets.id,
  parentName: parentTargets.name,
};

type TargetLabelRow = {
  targetId: string;
  targetName: string;
  targetKind: string;
  parentId: string | null;
  parentName: string | null;
};

export type TargetAreaColumns = {
  targetAreaId: string | null;
  targetAreaName: string | null;
};

export function withTargetLabel<T extends TargetLabelRow>({
  targetKind,
  parentId,
  parentName,
  ...row
}: T): Omit<T, "targetKind" | "parentId" | "parentName"> & TargetAreaColumns {
  const area = targetArea(
    { id: row.targetId, name: row.targetName, kind: targetKind },
    parentId !== null && parentName !== null
      ? { id: parentId, name: parentName }
      : null,
  );

  return {
    ...row,
    targetName: targetDisplayName(
      { name: row.targetName, kind: targetKind },
      parentName,
    ),
    targetAreaId: area?.id ?? null,
    targetAreaName: area?.name ?? null,
  };
}
