import type { CheckResponse } from "@haccp/shared";

/** What a save is compared with on the server, plus the reminders, which carry no time of their own. */
function saveState({ check, schedules, reminders }: CheckResponse): string {
  return JSON.stringify([
    check.latestVersion.id,
    check.updatedAt,
    schedules.map(({ id, updatedAt }) => [id, updatedAt]),
    reminders.map(({ offsetMinutes }) => offsetMinutes),
  ]);
}

export function sameCheck(a: CheckResponse, b: CheckResponse): boolean {
  return saveState(a) === saveState(b);
}
