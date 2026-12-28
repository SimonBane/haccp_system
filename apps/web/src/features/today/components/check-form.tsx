"use client";

import type { AnswersInput, CorrectiveInput } from "@haccp/shared";
import { useTranslations } from "next-intl";
import type { FormEvent, ReactNode } from "react";
import { SaveError } from "@/components/save-error";
import { Button } from "@/components/ui/button";
import { AnswerFields } from "@/features/checks/components/answer-fields";
import { useRecordEntry } from "../hooks/use-record-entry";
import type { EntryDraft, FormContext } from "../lib/entry-draft";
import { focusLeft } from "../lib/focus-left";
import { CorrectivePanel } from "./corrective-panel";

type Props = {
  /** Unique per check. Also the form's `key`, so the next check starts without this one's errors. */
  entryKey: string;
  form: FormContext;
  shown: EntryDraft;
  isTyped: boolean;
  isSaving: boolean;
  error: Error | null;
  saveLabel: string;
  disabled?: boolean;
  /** Sits beside Save, e.g. a way back out of an unsaved entry. */
  secondary?: ReactNode;
  onChange: (next: EntryDraft) => void;
  onReset?: () => void;
  /** The focus left the whole form. */
  onLeave?: () => void;
  onSubmit: (values: AnswersInput, corrective?: CorrectiveInput) => void;
};

/** One check's whole form: every field on its own row, then what was done if it fails. */
export function CheckForm({
  entryKey,
  form,
  shown,
  isTyped,
  isSaving,
  error,
  saveLabel,
  disabled = false,
  secondary,
  onChange,
  onReset,
  onLeave,
  onSubmit,
}: Props) {
  const t = useTranslations("TodayPage");
  const idPrefix = `check-${entryKey}`;

  const entry = useRecordEntry({ form, shown, onChange, onSubmit });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    entry.pressPrimary();
  }

  function handleReset() {
    entry.startOver();
    onReset?.();
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-5 max-xl:flex-1"
      onSubmit={handleSubmit}
      onBlur={(event) => {
        if (focusLeft(event)) onLeave?.();
      }}
      data-testid="check-form"
    >
      <fieldset
        disabled={disabled || isSaving}
        className="flex min-w-0 flex-col gap-5"
      >
        <AnswerFields
          idPrefix={idPrefix}
          definition={form.definition}
          limits={form.limits}
          draft={shown.values}
          issues={entry.issues}
          separator={form.separator}
          onChange={entry.changeField}
        />

        {entry.showCorrective ? (
          <CorrectivePanel
            idPrefix={idPrefix}
            settings={entry.correctiveSettings}
            selected={shown.answerIds}
            onToggle={entry.toggleAnswer}
            error={entry.correctiveError}
            required={entry.correctiveRequired}
            notes={shown.note}
            onNotesChange={entry.setNotes}
            notesError={entry.notesError}
          />
        ) : null}
      </fieldset>

      <div className="flex flex-wrap gap-2 max-xl:sticky max-xl:mt-auto max-xl:bottom-0 max-xl:-mx-4 max-xl:border-t max-xl:bg-popover max-xl:px-4 max-xl:pt-3 max-xl:pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {error ? (
          <div className="basis-full text-sm">
            <SaveError error={error} />
          </div>
        ) : null}
        <Button
          type="submit"
          disabled={disabled}
          isLoading={isSaving}
          className="max-xl:h-12 max-xl:flex-1"
          data-testid="record-save"
        >
          {entry.showCorrective ? t("recordDialog.saveDeviation") : saveLabel}
        </Button>
        {isTyped && onReset ? (
          <Button
            variant="ghost"
            disabled={isSaving}
            className="max-xl:h-12"
            onClick={handleReset}
            data-testid="record-reset"
          >
            {t("inline.reset")}
          </Button>
        ) : null}
        {secondary}
      </div>
    </form>
  );
}
