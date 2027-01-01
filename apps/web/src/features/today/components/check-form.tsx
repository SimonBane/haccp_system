"use client";

import { useTranslations } from "next-intl";
import {
  useRef,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";
import { SaveError } from "@/components/save-error";
import { Button } from "@/components/ui/button";
import { AnswerFields } from "@/features/checks/components/answer-fields";
import { useRecordEntry, type SubmitEntry } from "../hooks/use-record-entry";
import type { ClashDisplay } from "../lib/clash-display";
import type { EntryDraft, FormContext } from "../lib/entry-draft";
import { focusLeft } from "../lib/focus-left";
import { CorrectivePanel } from "./corrective-panel";
import { CLASH_REGION_CLASS, RecordClash } from "./record-clash";

type Props = {
  /** Unique per check. Also the form's `key`, so the next check starts without this one's errors. */
  entryKey: string;
  form: FormContext;
  shown: EntryDraft;
  /** Shows Reset, where there is an `onReset`. */
  isTyped?: boolean;
  isSaving: boolean;
  error: Error | null;
  /** Another record the person must choose about; as a card, the choice takes Save's place. */
  clash?: Pick<
    ComponentProps<typeof RecordClash>,
    | "checkItem"
    | "mine"
    | "differing"
    | "currentUserId"
    | "todayDate"
    | "onPutAside"
  > | null;
  /** Null while `clash` has to wait. */
  clashDisplay?: ClashDisplay;
  saveLabel: string;
  disabled?: boolean;
  /** Sits beside Save, e.g. a way back out of an unsaved entry. */
  secondary?: ReactNode;
  onChange: (next: EntryDraft) => void;
  onReset?: () => void;
  /** The focus left the whole form, or Save was pressed over a `clash`. */
  onLeave?: () => void;
  /** Set while a later record leaves nothing here to save: Save then shows it and sends nothing. */
  onShowTheirs?: () => void;
  onSubmit: SubmitEntry;
};

/** One check's whole form: every field on its own row, then what was done if it fails. */
export function CheckForm({
  entryKey,
  form,
  shown,
  isTyped = false,
  isSaving,
  error,
  clash = null,
  clashDisplay = null,
  saveLabel,
  disabled = false,
  secondary,
  onChange,
  onReset,
  onLeave,
  onShowTheirs,
  onSubmit,
}: Props) {
  const t = useTranslations("TodayPage");
  const idPrefix = `check-${entryKey}`;
  const isCard = clashDisplay === "card";
  const formElement = useRef<HTMLFormElement>(null);

  const entry = useRecordEntry({ form, shown, onChange, onSubmit });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Enter in a field also submits, and must not replace the other record.
    if (clash) {
      onLeave?.();
      return;
    }
    if (onShowTheirs) {
      entry.startOver();
      onShowTheirs();
      return;
    }
    entry.pressPrimary();
  }

  function handleReset() {
    entry.startOver();
    onReset?.();
  }

  return (
    <form
      ref={formElement}
      // Takes the focus back from the popup about a clash.
      tabIndex={-1}
      noValidate
      className="flex flex-col gap-5 outline-none max-xl:flex-1"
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

      <div className="flex flex-wrap gap-2 max-xl:sticky max-xl:bottom-0 max-xl:-mx-4 max-xl:mt-auto max-xl:border-t max-xl:bg-popover max-xl:px-4 max-xl:pt-3 max-xl:pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {error ? (
          <div className="basis-full text-sm">
            <SaveError error={error} />
          </div>
        ) : null}
        <div aria-live="polite" className={CLASH_REGION_CLASS}>
          {clash && clashDisplay ? (
            <RecordClash
              display={clashDisplay}
              {...clash}
              definition={form.definition}
              canReplace={!disabled}
              onReturnFocus={() =>
                formElement.current?.focus({ preventScroll: true })
              }
              onKeep={handleReset}
              onReplace={entry.pressPrimary}
            />
          ) : null}
        </div>
        {isCard ? null : (
          <Button
            type="submit"
            disabled={disabled}
            isLoading={isSaving}
            className="max-xl:h-12 max-xl:flex-1"
            data-testid="record-save"
          >
            {entry.showCorrective ? t("recordDialog.saveDeviation") : saveLabel}
          </Button>
        )}
        {isTyped && onReset && !isCard ? (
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
