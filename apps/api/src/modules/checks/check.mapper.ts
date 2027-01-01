import type {
  CheckDetails,
  CheckVersionResponse,
  CheckVersionSummaryMap,
} from "@haccp/shared";
import { instantToIso } from "@haccp/shared";
import type {
  CheckVersionRow,
  CheckVersionSummaryRow,
  CheckWithLatestVersion,
} from "./check.repository.js";

function toCheckVersionResponse(row: CheckVersionRow): CheckVersionResponse {
  return {
    id: row.id,
    checkId: row.checkId,
    version: row.version,
    definition: row.definition,
    createdAt: instantToIso(row.createdAt),
  };
}

export function toCheckDetails({
  check,
  latestVersion,
}: CheckWithLatestVersion): CheckDetails {
  return {
    id: check.id,
    name: check.name,
    category: check.category as CheckDetails["category"],
    appliesTo: check.appliesTo as CheckDetails["appliesTo"],
    onDemand: check.onDemand,
    latestVersion: toCheckVersionResponse(latestVersion),
    createdAt: instantToIso(check.createdAt),
    updatedAt: instantToIso(check.updatedAt),
  };
}

export function toCheckVersionSummaryMap(
  rows: CheckVersionSummaryRow[],
): CheckVersionSummaryMap {
  const map: CheckVersionSummaryMap = {};

  for (const row of rows) {
    map[row.version.id] = {
      id: row.version.id,
      checkId: row.version.checkId,
      checkName: row.checkName,
      category: row.category as CheckVersionSummaryMap[string]["category"],
      appliesTo: row.appliesTo as CheckVersionSummaryMap[string]["appliesTo"],
      onDemand: row.onDemand,
      version: row.version.version,
      publishedAt: instantToIso(row.version.createdAt),
      definition: row.version.definition,
    };
  }

  return map;
}
