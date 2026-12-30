"use client";

import type { TodayResponse } from "@haccp/shared";
import { useLocale } from "next-intl";
import { useState } from "react";
import { decimalSeparator } from "@/features/checks/lib/measurement";
import type { HeldDrafts } from "../lib/entry-draft";
import {
  dropUnsaved,
  holdDrafts,
  leaveHeld,
  settleHeld,
  type DraftChange,
  type HeldState,
} from "../lib/held-answers";
import { omitKeys } from "../lib/omit-keys";
import type { TodayDay } from "../lib/today-day";

/** Typed answers, held by the page so that closing a form, or another day, doesn't lose them. Leaving Today does. */
export function useHeldDrafts({
  day,
  response,
  scope,
  saving,
}: {
  /** Null until the selected day has loaded. */
  day: TodayDay | null;
  response: TodayResponse | undefined;
  /** The location and day on screen. */
  scope: string;
  saving: ReadonlySet<string>;
}): {
  drafts: HeldDrafts;
  typingIn: string | null;
  /** Keeps the base of a draft that is already held. */
  hold: (groupKey: string, changes: DraftChange[]) => void;
  forget: (keys: readonly string[]) => void;
  /** The checks and entries on screen that typed answers were lost from. */
  lostKeys: readonly string[];
  clearLost: () => void;
  /** Typing has ended: the focus left a form or a list row, or Save was pressed. */
  settle: () => void;
  /** Today was left. */
  drop: () => void;
} {
  const separator = decimalSeparator(useLocale());
  const [state, setState] = useState<HeldState>({
    drafts: {},
    typingIn: null,
    lostKeys: [],
  });

  // Settled during render, so new data never shows next to a draft it has overtaken.
  // Not on `day`: the clock rebuilds it every minute.
  const [settledFor, setSettledFor] = useState({ response, saving, scope });
  if (
    day &&
    (settledFor.response !== response ||
      settledFor.saving !== saving ||
      settledFor.scope !== scope)
  ) {
    // A check has the same key on every day, so another day must not show this one's loss.
    const start =
      settledFor.scope === scope
        ? state
        : { ...state, typingIn: null, lostKeys: [] };
    setSettledFor({ response, saving, scope });
    setState(settleHeld(start, day, { scope, saving, separator }));
  }

  return {
    drafts: state.drafts,
    typingIn: state.typingIn,
    hold: (groupKey, changes) =>
      setState((current) => holdDrafts(current, { scope, groupKey }, changes)),
    forget: (keys) =>
      setState((current) => ({
        ...current,
        drafts: omitKeys(current.drafts, keys),
      })),
    lostKeys: state.lostKeys,
    clearLost: () => setState((current) => ({ ...current, lostKeys: [] })),
    settle: () =>
      setState((current) =>
        leaveHeld(current, day, { scope, saving, separator }),
      ),
    drop: () => setState((current) => dropUnsaved(current, saving)),
  };
}
