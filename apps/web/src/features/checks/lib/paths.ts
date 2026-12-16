import { locationScopedPath } from "@/lib/api/paths";

export const CHECKS_PATH = "/dashboard/checks";

/** The API path a check is saved to: the collection for a new one, the check itself otherwise. */
export function checkApiPath(
  locationId: string,
  checkId: string | null,
): string {
  const checks = locationScopedPath(locationId, "checks");
  return checkId === null ? checks : `${checks}/${checkId}`;
}

export type CheckTab = "build" | "preview";

export type CheckCard = "what" | "when";

export function checkPath(checkId: string, tab?: CheckTab): string {
  const path = `${CHECKS_PATH}/${checkId}`;
  return tab && tab !== "build" ? `${path}?tab=${tab}` : path;
}

export function newCheckPath(duplicateOf?: string): string {
  return duplicateOf
    ? `${CHECKS_PATH}/new?from=${duplicateOf}`
    : `${CHECKS_PATH}/new`;
}

export function parseCheckTab(value: unknown): CheckTab {
  return value === "preview" ? value : "build";
}

export function whenCardPath(checkId: string): string {
  return `${checkPath(checkId)}?card=when`;
}

/** Old schedule links (`?tab=schedule`, `?schedule=<id>`) open the When card. */
export function parseCheckCard(params: {
  card?: unknown;
  tab?: unknown;
  schedule?: unknown;
}): CheckCard | null {
  if (params.card === "what" || params.card === "when") return params.card;
  if (params.tab === "schedule" || typeof params.schedule === "string") {
    return "when";
  }
  return null;
}
