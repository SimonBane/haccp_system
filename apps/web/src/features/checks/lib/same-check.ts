import { checkBaseOf, type CheckResponse } from "@haccp/shared";

/** What a save is compared with on the server, plus the reminders, which carry no time of their own. */
function saveState({ check, schedules, reminders }: CheckResponse): string {
  return JSON.stringify([
    check.latestVersion.id,
    checkBaseOf(check, schedules),
    reminders.map(({ offsetMinutes }) => offsetMinutes),
  ]);
}

export function sameCheck(a: CheckResponse, b: CheckResponse): boolean {
  return saveState(a) === saveState(b);
}
