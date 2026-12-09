export const CHECKS_PATH = "/dashboard/checks";

export type CheckTab = "build" | "schedule" | "preview";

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
