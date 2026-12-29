"use client";

import type { FormDefinition } from "@haccp/shared";
import { useLocale } from "next-intl";
import { decimalSeparator } from "@/features/checks/lib/measurement";
import { useClashDisplay } from "../hooks/use-clash-display";
import { draftAsRecord } from "../lib/clash-summary";
import {
  differingFields,
  entryView,
  isUneditedTheirs,
  savedRecord,
} from "../lib/entry-draft";
import type { HeldAnswers } from "../lib/held-answers";
import { shownFailure } from "../lib/save-round";
import type { TodayCheck } from "../lib/today-day";
import { CheckForm } from "./check-form";

type Props = {
  /** The check or entry in the list that this form belongs to. */
  groupKey: string;
  check: TodayCheck;
  definition: FormDefinition;
  answers: HeldAnswers;
  currentUserId: string;
  todayDate: string;
  saveLabel: string;
  disabled?: boolean;
  onSaved: () => void;
  /** Save was pressed, but a colleague had already recorded the same: nothing was sent. */
  onTheirsShown?: () => void;
};

/** A check's form with the answers the page holds for it. */
export function HeldCheckForm({
  groupKey,
  check,
  definition,
  answers,
  currentUserId,
  todayDate,
  saveLabel,
  disabled,
  onSaved,
  onTheirsShown,
}: Props) {
  const separator = decimalSeparator(useLocale());
  const { key, checkItem } = check;
  const form = { definition, limits: checkItem.resolvedLimits, separator };
  const isSaving = answers.saving.has(key);
  const held = answers.drafts[key];
  const view = entryView(form, held, savedRecord(checkItem), isSaving);
  const { clash } = view;
  const { displayOf, putAside } = useClashDisplay();

  function showTheirs() {
    answers.reset([key]);
    onTheirsShown?.();
  }

  return (
    <CheckForm
      key={key}
      entryKey={key}
      form={form}
      shown={view.shown}
      isTyped={view.isTyped}
      isSaving={isSaving}
      error={shownFailure(answers.failures, check)}
      clash={
        clash
          ? {
              checkItem,
              mine: draftAsRecord(form, view.shown),
              differing: differingFields(form, view.shown, clash),
              currentUserId,
              todayDate,
              onPutAside: () => putAside(key, clash),
            }
          : null
      }
      clashDisplay={displayOf(key, clash, answers.typingIn === key)}
      saveLabel={saveLabel}
      disabled={disabled}
      onChange={(draft) => answers.hold(groupKey, [{ check, draft }])}
      onReset={() => answers.reset([key])}
      onLeave={answers.settle}
      onShowTheirs={view.isSuperseded ? showTheirs : undefined}
      onSubmit={async (values, corrective, startOver) => {
        // Here and not at the press, so an action can still be added to their failed record.
        if (isUneditedTheirs(form, held, checkItem, currentUserId)) {
          startOver();
          showTheirs();
          return;
        }
        const saved = await answers.save([{ check, values, corrective }]);
        if (saved.length > 0) onSaved();
      }}
    />
  );
}
