import type { TargetResponse } from "@haccp/shared";
import type { TargetWithScheduleCountRow } from "./target.repository.js";
import { instantToIso } from "@haccp/shared";

export function toTargetResponse({
  target,
  scheduleCount,
}: TargetWithScheduleCountRow): TargetResponse {
  return {
    id: target.id,
    locationId: target.locationId,
    name: target.name,
    kind: target.kind as TargetResponse["kind"],
    parentId: target.parentId,
    limits: target.limits,
    scheduleCount,
    createdAt: instantToIso(target.createdAt),
    updatedAt: instantToIso(target.updatedAt),
  };
}
