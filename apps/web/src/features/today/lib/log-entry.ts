import {
  CHECK_APPLIES_TO,
  type TodayOnDemandCheck,
  type TodayOnDemandItem,
} from "@haccp/shared";
import type { EntryDraft } from "./entry-draft";

/** Typed answers, with the version of the form they were typed in. */
export type LogDraft = EntryDraft & { checkVersionId: string };

/** False once an admin changed or removed the form or item the answers were typed for. */
export function draftFits(
  draft: LogDraft,
  form: TodayOnDemandCheck | null,
  item: TodayOnDemandItem | null,
): boolean {
  if (!form || form.checkVersionId !== draft.checkVersionId) return false;
  return (form.appliesTo === CHECK_APPLIES_TO.PER_ITEM) === (item !== null);
}
