"use client";

import {
  asksForCorrectiveAction,
  CORRECTIVE_ACTION_MODE,
  correctiveSettings,
  RECORD_RESULT,
  resolveCorrective,
  type AnswersInput,
  type CorrectiveInput,
} from "@haccp/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  draftToAnswers,
  evaluateAnswerDraft,
  validateAnswerDraft,
  type FieldDraft,
} from "@/features/checks/lib/answer-draft";
import { toggleCorrectiveAnswer } from "@/features/checks/lib/corrective-answers";
import { correctiveNoteShown } from "@/features/checks/lib/check-builder";
import { NOTES_MAX_LENGTH } from "../lib/corrective-action";
import type { EntryDraft, FormContext } from "../lib/entry-draft";

type Params = {
  form: FormContext;
  shown: EntryDraft;
  onChange: (next: EntryDraft) => void;
  onSubmit: SubmitEntry;
};

/** `startOver` closes the corrective action step, for when nothing is sent after all. */
export type SubmitEntry = (
  values: AnswersInput,
  corrective: CorrectiveInput | undefined,
  startOver: () => void,
) => void;

/** The steps of filling in a form. The answers themselves are the caller's. */
export function useRecordEntry({ form, shown, onChange, onSubmit }: Params) {
  const t = useTranslations("TodayPage.recordDialog");
  const { definition, limits } = form;
  const settings = correctiveSettings(definition);
  const noteShown = correctiveNoteShown(settings);
  const [askedForAction, setAskedForAction] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const issues = validateAnswerDraft(definition, shown.values);
  const evaluated = evaluateAnswerDraft(definition, limits, shown.values);
  const hasIssues = Object.keys(issues).length > 0;
  const isFailing = evaluated.result === RECORD_RESULT.FAIL;
  const asksForAction = asksForCorrectiveAction(definition);
  const hasAction = shown.answerIds.length > 0 || shown.note !== "";
  const showCorrective =
    (askedForAction || hasAction) && isFailing && asksForAction;
  const correctiveRequired =
    definition.correctiveAction === CORRECTIVE_ACTION_MODE.REQUIRED_ON_FAIL;

  // A note typed before the form stopped taking one is not sent: the server would refuse it.
  const corrective: CorrectiveInput = {
    answerIds: shown.answerIds,
    note: noteShown ? shown.note : "",
  };

  const notesError =
    noteShown && shown.note.length > NOTES_MAX_LENGTH
      ? t("validation.notesMax")
      : null;

  const correctiveError =
    resolveCorrective(definition, corrective).issue === "required"
      ? t("validation.correctiveRequired")
      : null;

  function changeField(fieldId: string, next: FieldDraft) {
    onChange({ ...shown, values: { ...shown.values, [fieldId]: next } });
  }

  function changeAction(next: Partial<Pick<EntryDraft, "answerIds" | "note">>) {
    // Taking back the only action must not take the panel away.
    setAskedForAction(true);
    onChange({ ...shown, ...next });
  }

  function startOver() {
    setShowErrors(false);
    setAskedForAction(false);
  }

  function pressPrimary() {
    setShowErrors(true);
    if (hasIssues) return;

    if (!isFailing || !asksForAction) {
      onSubmit(draftToAnswers(definition, shown.values), undefined, startOver);
      return;
    }

    if (!showCorrective) {
      setShowErrors(false);
      setAskedForAction(true);
      return;
    }

    if (notesError || correctiveError) return;

    onSubmit(draftToAnswers(definition, shown.values), corrective, startOver);
  }

  return {
    changeField,
    showCorrective,
    correctiveRequired,
    correctiveSettings: settings,
    toggleAnswer: (answerId: string) =>
      changeAction({
        answerIds: toggleCorrectiveAnswer(
          shown.answerIds,
          answerId,
          settings.multiple,
        ),
      }),
    setNotes: (note: string) => changeAction({ note }),
    pressPrimary,
    startOver,
    issues: showErrors ? issues : {},
    notesError: showErrors ? notesError : null,
    correctiveError: showErrors ? correctiveError : null,
  };
}
