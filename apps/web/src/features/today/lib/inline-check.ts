import {
  FIELD_TYPE,
  type AnswersInput,
  type FormDefinition,
  type FormField,
} from "@haccp/shared";
import {
  draftToAnswers,
  evaluateAnswerDraft,
  validateAnswerDraft,
  type DraftIssue,
  type FieldDraft,
} from "@/features/checks/lib/answer-draft";
import {
  differingFields,
  draftFromRecord,
  entryView,
  isEmptyDraft,
  isTyped,
  savedRecord,
  type EntryDraft,
  type FormContext,
  type HeldDraft,
  type HeldDrafts,
  type SavedRecord,
} from "./entry-draft";
import type { TodayCheck } from "./today-day";

/** More buttons than this no longer fit beside the item's name on a phone, so a single choice becomes a select. */
const INLINE_MAX_BUTTONS = 3;

/** The id a lone checkbox answers with, since it has no options of its own. */
export const TICK_OPTION_ID = "tick";

export type InlineOption = { id: string; label: string; fails: boolean };

export type InlineRow = {
  check: TodayCheck;
  /** The draft when there is one, else what is saved. */
  value: FieldDraft;
  answerIds: string[];
  note: string;
  /** Differs from what was saved when typing began. */
  hasDraft: boolean;
  isSaving: boolean;
  /** Another record that the person must choose about first. */
  clash: SavedRecord | null;
  /** The fields that `clash` answers differently. */
  differing: string[];
  isEmpty: boolean;
  /** Changed, complete, valid and not clashing: Done would save it. */
  isReady: boolean;
  /** Changed but not something the server would take, such as "4," mid-typing. */
  issue: DraftIssue | null;
  fails: boolean;
};

/** A form with one control is answered on each item's row, without opening it. */
export function inlineField(definition: FormDefinition): FormField | null {
  return definition.fields.length === 1 ? (definition.fields[0] ?? null) : null;
}

/** Ticks and short choices answer with buttons; null when the row needs an input or a select. */
export function inlineOptions(field: FormField): InlineOption[] | null {
  if (field.type === FIELD_TYPE.CHECKBOX) {
    return [{ id: TICK_OPTION_ID, label: field.label, fails: false }];
  }
  if (
    field.type === FIELD_TYPE.CHOICE &&
    (field.multiple || field.options.length <= INLINE_MAX_BUTTONS)
  ) {
    return field.options;
  }
  return null;
}

/** What "Complete all" fills in; null when there is no obvious passing answer. */
export function passingDraft(field: FormField): FieldDraft | null {
  if (field.type === FIELD_TYPE.CHECKBOX) {
    return { type: FIELD_TYPE.CHECKBOX, value: true };
  }
  if (field.type === FIELD_TYPE.CHOICE && !field.multiple) {
    const pass = field.options.find((option) => !option.fails);
    return pass ? { type: FIELD_TYPE.CHOICE, value: [pass.id] } : null;
  }
  return null;
}

export function isOptionSelected(value: FieldDraft, optionId: string): boolean {
  if (value.type === FIELD_TYPE.CHECKBOX) {
    return optionId === TICK_OPTION_ID && value.value;
  }
  return value.type === FIELD_TYPE.CHOICE && value.value.includes(optionId);
}

/** A second tap on the chosen option takes it back. */
export function toggleOption(
  field: FormField,
  value: FieldDraft,
  optionId: string,
): FieldDraft {
  if (field.type === FIELD_TYPE.CHECKBOX) {
    return {
      type: FIELD_TYPE.CHECKBOX,
      value: value.type === FIELD_TYPE.CHECKBOX ? !value.value : true,
    };
  }
  const selected = value.type === FIELD_TYPE.CHOICE ? value.value : [];
  if (selected.includes(optionId)) {
    return {
      type: FIELD_TYPE.CHOICE,
      value: selected.filter((id) => id !== optionId),
    };
  }
  return {
    type: FIELD_TYPE.CHOICE,
    value:
      field.type === FIELD_TYPE.CHOICE && field.multiple
        ? [...selected, optionId]
        : [optionId],
  };
}

function savedValue(
  form: FormContext,
  field: FormField,
  record: SavedRecord | null,
): FieldDraft {
  const saved = draftFromRecord(form, record).values[field.id];
  if (!saved) throw new Error(`No draft for field ${field.id}`);
  return saved;
}

export function inlineAnswers(
  definition: FormDefinition,
  field: FormField,
  value: FieldDraft,
): AnswersInput {
  return draftToAnswers(definition, { [field.id]: value });
}

export function sameAnswer(
  definition: FormDefinition,
  field: FormField,
  a: FieldDraft,
  b: FieldDraft,
): boolean {
  // "-" or "4," sends the same null as an empty field, but is not the same as one.
  return (
    isEmptyDraft(a) === isEmptyDraft(b) &&
    JSON.stringify(inlineAnswers(definition, field, a)) ===
      JSON.stringify(inlineAnswers(definition, field, b))
  );
}

export function inlineRows(
  definition: FormDefinition,
  field: FormField,
  checks: readonly TodayCheck[],
  drafts: HeldDrafts,
  separator: string,
  saving: ReadonlySet<string>,
): InlineRow[] {
  return checks.map((check) => {
    const form = {
      definition,
      limits: check.checkItem.resolvedLimits,
      separator,
    };
    const held = drafts[check.key];
    const current = savedRecord(check.checkItem);
    const isSaving = saving.has(check.key);
    const view = entryView(form, held, current, isSaving);
    const value =
      view.shown.values[field.id] ?? savedValue(form, field, current);
    const isEmpty = isEmptyDraft(value);
    const issue = isEmpty
      ? null
      : (validateAnswerDraft(definition, { [field.id]: value })[field.id] ??
        null);
    const hasDraft = view.isTyped;
    const fails =
      !isEmpty &&
      issue === null &&
      evaluateAnswerDraft(definition, form.limits, {
        [field.id]: value,
      }).failedFieldIds.includes(field.id);

    return {
      check,
      value,
      answerIds: held?.answerIds ?? [],
      note: held?.note ?? "",
      hasDraft,
      isSaving,
      clash: view.clash,
      differing: view.clash
        ? differingFields(form, view.shown, view.clash)
        : [],
      isEmpty,
      isReady: hasDraft && !isEmpty && issue === null && view.clash === null,
      issue: hasDraft ? issue : null,
      fails,
    };
  });
}

/** What Reset drops. A clashing row has its own way back. */
export function resettableKeys(rows: readonly InlineRow[]): string[] {
  return rows.filter((row) => !row.clash).map((row) => row.check.key);
}

/** Whether Done may close the list: all that was sent is saved, and no other row has something typed in it. */
export function isListDone(
  rows: readonly InlineRow[],
  sent: readonly string[],
  saved: readonly string[],
): boolean {
  return (
    saved.length === sent.length &&
    rows.every((row) => !row.hasDraft || sent.includes(row.check.key))
  );
}

function sameText(a: FieldDraft, b: FieldDraft): boolean {
  if (a.type === FIELD_TYPE.MEASUREMENT || b.type === FIELD_TYPE.MEASUREMENT) {
    return (
      a.type === b.type &&
      "digits" in a &&
      "digits" in b &&
      a.sign === b.sign &&
      a.digits === b.digits
    );
  }
  return a.value === b.value;
}

/** With the saved answer and no action chosen, a row holds the saved action, so that it doesn't count as typed. */
function rowDraft(
  form: FormContext,
  base: SavedRecord | null,
  draft: EntryDraft,
): EntryDraft {
  const isAsSaved =
    base !== null &&
    draft.answerIds.length === 0 &&
    draft.note.trim() === "" &&
    differingFields(form, draft, base).length === 0;
  if (!isAsSaved) return draft;
  return {
    ...draft,
    answerIds: [...(base.corrective?.answerIds ?? [])],
    note: base.corrective?.note ?? "",
  };
}

/** The row's draft with another action chosen. */
export function withAction(
  form: FormContext,
  held: HeldDraft,
  next: Partial<Pick<EntryDraft, "answerIds" | "note">>,
): EntryDraft {
  return rowDraft(form, held.base, {
    values: held.values,
    answerIds: held.answerIds,
    note: held.note,
    ...next,
  });
}

/** The row's next draft, or null once it can show what is saved again. */
export function withValue(
  form: FormContext,
  field: FormField,
  check: TodayCheck,
  held: HeldDraft | undefined,
  next: FieldDraft,
): EntryDraft | null {
  const current = savedRecord(check.checkItem);
  const base = held ? held.base : current;
  const before = savedValue(form, field, base);

  // An emptied tap row shows what is saved again; an emptied input stays empty so it can be retyped.
  const isTap =
    next.type === FIELD_TYPE.CHECKBOX || next.type === FIELD_TYPE.CHOICE;
  const isBack = isTap
    ? isEmptyDraft(next) || sameAnswer(form.definition, field, next, before)
    : // Only the very same text: "3,0" may be on its way to "3,05".
      base?.recordedAt === current?.recordedAt && sameText(next, before);
  if (isBack) return null;

  // An untyped row may hold the saved action, which another answer must not take over.
  const chosen = held && isTyped(form, held) ? held : null;
  return rowDraft(form, base, {
    values: { [field.id]: next },
    answerIds: chosen?.answerIds ?? [],
    note: chosen?.note ?? "",
  });
}
