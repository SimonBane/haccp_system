import { defaultRecordsDateRange } from "@haccp/shared";
import type { RecordsDateRange } from "./records-grid-config";

/** Null until someone chooses: the default days move on with the calendar. */
export function shownRange(
  chosen: RecordsDateRange | null,
  today: string,
): RecordsDateRange {
  return chosen ?? defaultRecordsDateRange(today);
}
