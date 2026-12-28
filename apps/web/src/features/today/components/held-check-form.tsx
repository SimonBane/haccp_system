"use client";

import type { FormDefinition } from "@haccp/shared";
import { useLocale } from "next-intl";
import { decimalSeparator } from "@/features/checks/lib/measurement";
import { differingFields, entryView, savedRecord } from "../lib/entry-draft";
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
}: Props) {
  const separator = decimalSeparator(useLocale());
  const { key, checkItem } = check;
  const form = { definition, limits: checkItem.resolvedLimits, separator };
  const isSaving = answers.saving.has(key);
  const view = entryView(
    form,
    answers.drafts[key],
    savedRecord(checkItem),
    isSaving,
  );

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
        view.clash
          ? {
              checkItem,
              differing: differingFields(form, view.shown, view.clash),
              currentUserId,
              todayDate,
            }
          : null
      }
      saveLabel={saveLabel}
      disabled={disabled}
      onChange={(draft) => answers.hold(groupKey, [{ check, draft }])}
      onReset={() => answers.reset([key])}
      onLeave={answers.settle}
      onSubmit={async (values, corrective) => {
        const saved = await answers.save([{ check, values, corrective }]);
        if (saved.length > 0) onSaved();
      }}
    />
  );
}
