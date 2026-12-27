import type { Location } from "../../core/db/schema/locations.js";
import type { LocationResponse } from "@haccp/shared";
import { instantToIso } from "@haccp/shared";

export function toLocationResponse(location: Location): LocationResponse {
  return {
    id: location.id,
    organizationId: location.organizationId,
    name: location.name,
    isDefault: location.isDefault,
    createdAt: instantToIso(location.createdAt),
    updatedAt: instantToIso(location.updatedAt),
  };
}
