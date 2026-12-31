"use client";

import {
  correctiveSettings,
  type FormDefinition,
  type FormField,
} from "@haccp/shared";
import type { FieldDraft } from "@/features/checks/lib/answer-draft";
import { toggleCorrectiveAnswer } from "@/features/checks/lib/corrective-answers";
import {
  isEmptyDraft,
  type EntryDraft,
  type FormContext,
} from "../lib/entry-draft";
import type { HeldAnswers } from "../lib/held-answers";
import {
  inlineRows,
  passingDraft,
  resettableKeys,
  toggleOption,
  withAction,
  withValue,
} from "../lib/inline-check";
import type { TodayCheck, TodayGroup } from "../lib/today-day";

type Params = {
  group: TodayGroup;
  definition: FormDefinition;
  field: FormField;
  separator: string;
  /** Held by the page, so leaving a check with readings typed in does not lose them. */
  answers: Pick<HeldAnswers, "drafts" | "saving" | "hold" | "reset">;
};

/** Answers stay local until Done, so a slip of the finger never becomes a record. */
export function useInlineDraft({
  group,
  definition,
  field,
  separator,
  answers: { drafts, saving, hold, reset: resetKeys },
}: Params) {
  const rows = inlineRows(
    definition,
    field,
    group.checks,
    drafts,
    separator,
    saving,
  );
  const checkByKey = new Map(group.checks.map((check) => [check.key, check]));

  const formOf = (check: TodayCheck): FormContext => ({
    definition,
    limits: check.checkItem.resolvedLimits,
    separator,
  });

  function change(key: string, next: FieldDraft) {
    const check = checkByKey.get(key);
    if (!check) return;
    const draft = withValue(formOf(check), field, check, drafts[key], next);
    if (draft) hold(group.key, [{ check, draft }]);
    else resetKeys([key]);
  }

  function choose(key: string, optionId: string) {
    const row = rows.find((item) => item.check.key === key);
    if (row) change(key, toggleOption(field, row.value, optionId));
  }

  /** The action belongs to a changed answer, so it needs a draft to go on. */
  function changeAction(
    key: string,
    next: Partial<Pick<EntryDraft, "answerIds" | "note">>,
  ) {
    const check = checkByKey.get(key);
    const own = drafts[key];
    if (!check || !own) return;
    hold(group.key, [{ check, draft: withAction(formOf(check), own, next) }]);
  }

  const { multiple } = correctiveSettings(definition);

  function toggleAnswer(key: string, answerId: string) {
    changeAction(key, {
      answerIds: toggleCorrectiveAnswer(
        drafts[key]?.answerIds ?? [],
        answerId,
        multiple,
      ),
    });
  }

  function setNote(key: string, note: string) {
    changeAction(key, { note });
  }

  const passing = passingDraft(field);

  function completeAll() {
    if (!passing) return;
    hold(
      group.key,
      rows
        .filter((row) => isEmptyDraft(row.value))
        .map(({ check }) => ({
          check,
          draft: { values: { [field.id]: passing }, answerIds: [], note: "" },
        })),
    );
  }

  function reset() {
    resetKeys(resettableKeys(rows));
  }

  return {
    rows,
    canCompleteAll: passing !== null,
    change,
    choose,
    toggleAnswer,
    setNote,
    completeAll,
    reset,
  };
}
