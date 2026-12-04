import { targetArea, targetDisplayName } from "@haccp/shared";
import { alias } from "drizzle-orm/pg-core";
import { targets } from "../../core/db/schema/targets.js";

/** Left-join on `targets.parentId` so an item can be given its room. */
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

/** `targetName` is the item's own and what snapshots store; `targetLabel` is what a list of live items shows. */
export type TargetLabelColumns = TargetAreaColumns & { targetLabel: string };

export function withTargetLabel<T extends TargetLabelRow>({
  targetKind,
  parentId,
  parentName,
  ...row
}: T): Omit<T, "targetKind" | "parentId" | "parentName"> & TargetLabelColumns {
  const area = targetArea(
    { id: row.targetId, name: row.targetName, kind: targetKind },
    parentId !== null && parentName !== null
      ? { id: parentId, name: parentName }
      : null,
  );

  return {
    ...row,
    targetLabel: targetDisplayName(
      { name: row.targetName, kind: targetKind },
      parentName,
    ),
    targetAreaId: area?.id ?? null,
    targetAreaName: area?.name ?? null,
  };
}
