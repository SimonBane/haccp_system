import type { SaveFailure, CheckSave } from "./save-round";
import {
  savedRecord,
  settleDrafts,
  type EntryDraft,
  type HeldDrafts,
} from "./entry-draft";
import type { TodayCheck, TodayDay } from "./today-day";

export type DraftChange = { check: TodayCheck; draft: EntryDraft };

/** What the page holds for its forms and lists. */
export type HeldAnswers = {
  drafts: HeldDrafts;
  /** Checks being saved. Their form or row is disabled. */
  saving: ReadonlySet<string>;
  failures: Record<string, SaveFailure>;
  hold: (groupKey: string, changes: DraftChange[]) => void;
  reset: (keys: readonly string[]) => void;
  /** The focus left a form or a list row. */
  settle: () => void;
  /** Resolves with the keys that were saved. */
  save: (saves: CheckSave[]) => Promise<string[]>;
};

/** `lostKeys` are the checks and entries whose typed answers have nowhere to go any more. */
export type HeldState = { drafts: HeldDrafts; lostKeys: readonly string[] };

type DraftPlace = { scope: string; groupKey: string };

export function hasDraftIn(drafts: HeldDrafts, place: DraftPlace): boolean {
  return Object.values(drafts).some(
    (held) => held.scope === place.scope && held.groupKey === place.groupKey,
  );
}

/** A check already held keeps its base: the record typing began from. */
export function holdDrafts(
  drafts: HeldDrafts,
  place: DraftPlace,
  changes: readonly DraftChange[],
): HeldDrafts {
  const next = { ...drafts };
  for (const { check, draft } of changes) {
    const held = drafts[check.key];
    next[check.key] = {
      values: draft.values,
      answerIds: draft.answerIds,
      note: draft.note,
      ...place,
      base: held ? held.base : savedRecord(check.checkItem),
    };
  }
  return next;
}

/** Returns `state` itself when nothing changes, since it also runs during render. */
export function settleHeld(
  state: HeldState,
  day: TodayDay,
  options: Parameters<typeof settleDrafts>[2],
): HeldState {
  const { drafts, lostIn } = settleDrafts(state.drafts, day, options);
  return drafts === state.drafts
    ? state
    : { drafts, lostKeys: [...state.lostKeys, ...lostIn] };
}
