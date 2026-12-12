export const CHECKS_PATH = "/dashboard/checks";

export type CheckTab = "build" | "schedule" | "preview";

export type CheckCard = "what" | "when";

export function checkPath(formId: string, tab?: CheckTab): string {
  const path = `${CHECKS_PATH}/${formId}`;
  return tab && tab !== "build" ? `${path}?tab=${tab}` : path;
}

export function newCheckPath(duplicateOf?: string): string {
  return duplicateOf
    ? `${CHECKS_PATH}/new?from=${duplicateOf}`
    : `${CHECKS_PATH}/new`;
}

/** Opens the check on its Schedule tab with that schedule's editor already open. */
export function scheduleEditPath(formId: string, scheduleId: string): string {
  return `${checkPath(formId, "schedule")}&schedule=${scheduleId}`;
}

export function parseCheckTab(value: unknown): CheckTab {
  return value === "schedule" || value === "preview" ? value : "build";
}

export function whenCardPath(formId: string): string {
  return `${CHECKS_PATH}/${formId}?card=when`;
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
