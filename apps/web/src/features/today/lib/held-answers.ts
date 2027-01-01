import {
  savedRecord,
  settleDrafts,
  type EntryDraft,
  type HeldDrafts,
} from "./entry-draft";
import type { SaveFailure, CheckSave } from "./save-round";
import type { TodayCheck, TodayDay } from "./today-day";

export type DraftChange = { check: TodayCheck; draft: EntryDraft };

/** What the page holds for its forms and lists. */
export type HeldAnswers = {
  drafts: HeldDrafts;
  /** The check last typed in, until the focus leaves it or it is saved. */
  typingIn: string | null;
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

export type HeldState = {
  drafts: HeldDrafts;
  /** The check last typed in, until the focus leaves it. */
  typingIn: string | null;
  /** The checks and entries whose typed answers have nowhere to go any more. */
  lostKeys: readonly string[];
};

type DraftPlace = { scope: string; groupKey: string };

export function hasDraftIn(drafts: HeldDrafts, place: DraftPlace): boolean {
  return Object.values(drafts).some(
    (held) => held.scope === place.scope && held.groupKey === place.groupKey,
  );
}

/** A check already held keeps its base: the record typing began from. */
export function holdDrafts(
  state: HeldState,
  place: DraftPlace,
  changes: readonly DraftChange[],
): HeldState {
  const drafts = { ...state.drafts };
  for (const { check, draft } of changes) {
    const held = state.drafts[check.key];
    drafts[check.key] = {
      values: draft.values,
      answerIds: draft.answerIds,
      note: draft.note,
      ...place,
      base: held ? held.base : savedRecord(check.checkItem),
    };
  }
  // "Complete all" changes several at once, and is not typing.
  const [only, ...others] = changes;
  const typingIn = only && others.length === 0 ? only.check.key : null;
  return { ...state, drafts, typingIn };
}

type SettleOptions = Omit<Parameters<typeof settleDrafts>[2], "typingIn">;

/** For new data. Returns `state` itself when nothing changes, since it runs during render. */
export function settleHeld(
  state: HeldState,
  day: TodayDay,
  options: SettleOptions,
): HeldState {
  const { drafts, lostIn } = settleDrafts(state.drafts, day, {
    ...options,
    typingIn: state.typingIn,
  });
  return drafts === state.drafts
    ? state
    : { ...state, drafts, lostKeys: [...state.lostKeys, ...lostIn] };
}

/** For when the focus leaves a form or a list row. `day` is null while it loads. */
export function leaveHeld(
  state: HeldState,
  day: TodayDay | null,
  options: SettleOptions,
): HeldState {
  const left = state.typingIn === null ? state : { ...state, typingIn: null };
  return day ? settleHeld(left, day, options) : left;
}

/** For when Today is left. What is being saved stays, in case the save fails. */
export function dropUnsaved(
  state: HeldState,
  saving: ReadonlySet<string>,
): HeldState {
  const drafts = Object.fromEntries(
    Object.entries(state.drafts).filter(([key]) => saving.has(key)),
  );
  return { drafts, typingIn: null, lostKeys: [] };
}
