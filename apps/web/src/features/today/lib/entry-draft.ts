import {
  FIELD_TYPE,
  RECORD_RESULT,
  RECORD_STATE,
  type CorrectiveInput,
  type FormDefinition,
  type RecordValues,
  type ResolvedLimits,
  type StoredAnswer,
  type TodayCheckItem,
} from "@haccp/shared";
import {
  createAnswerDraft,
  evaluateAnswerDraft,
  measurementDraftValue,
  type AnswerDraft,
  type FieldDraft,
} from "@/features/checks/lib/answer-draft";
import { savedCorrective } from "./corrective-action";
import type { TodayDay } from "./today-day";

export type SavedRecord = {
  recordedAt: string;
  values: RecordValues;
  corrective: CorrectiveInput | null;
};

export type FormContext = {
  definition: FormDefinition;
  limits: ResolvedLimits;
  separator: string;
};

export type EntryDraft = {
  values: AnswerDraft;
  answerIds: string[];
  note: string;
};

/** `base` is what was saved when typing began. */
export type HeldDraft = EntryDraft & {
  scope: string;
  groupKey: string;
  base: SavedRecord | null;
};

/** By check key. */
export type HeldDrafts = Record<string, HeldDraft>;

export function isEmptyDraft(value: FieldDraft): boolean {
  switch (value.type) {
    case FIELD_TYPE.CHECKBOX:
      return !value.value;
    case FIELD_TYPE.MEASUREMENT:
      return value.digits === "";
    case FIELD_TYPE.CHOICE:
      return value.value.length === 0;
    default:
      return value.value.trim() === "";
  }
}

export function savedRecord(checkItem: TodayCheckItem): SavedRecord | null {
  if (
    checkItem.recordState !== RECORD_STATE.ACTIVE ||
    checkItem.completedAt === null
  ) {
    return null;
  }
  return {
    recordedAt: checkItem.completedAt,
    values: checkItem.values ?? {},
    corrective: savedCorrective(checkItem),
  };
}

export function draftFromRecord(
  form: FormContext,
  record: SavedRecord | null,
): EntryDraft {
  return {
    values: createAnswerDraft(
      form.definition,
      form.limits,
      record?.values ?? null,
      form.separator,
    ),
    answerIds: [...(record?.corrective?.answerIds ?? [])],
    note: record?.corrective?.note ?? "",
  };
}

/** Comparable text, null while empty; "-" is not empty though it has no number yet. */
function draftContent(entry: FieldDraft | undefined): string | null {
  if (!entry || isEmptyDraft(entry)) return null;
  switch (entry.type) {
    case FIELD_TYPE.CHECKBOX:
      return String(entry.value);
    case FIELD_TYPE.MEASUREMENT:
      return String(measurementDraftValue(entry));
    case FIELD_TYPE.CHOICE:
      return JSON.stringify([...entry.value].sort());
    default:
      return entry.value.trim();
  }
}

/** The same text for a saved answer, so comparing needs no form. */
function storedContent(answer: StoredAnswer | undefined): string | null {
  if (!answer) return null;
  switch (answer.type) {
    case FIELD_TYPE.CHECKBOX:
      return answer.value ? String(answer.value) : null;
    case FIELD_TYPE.MEASUREMENT:
      return answer.value === null ? null : String(answer.value);
    case FIELD_TYPE.CHOICE:
      return answer.value.length === 0
        ? null
        : JSON.stringify([...answer.value].sort());
    default:
      return answer.value?.trim() || null;
  }
}

function differingIds(
  fieldIds: readonly string[],
  values: AnswerDraft,
  record: SavedRecord | null,
): string[] {
  return fieldIds.filter(
    (id) => draftContent(values[id]) !== storedContent(record?.values[id]),
  );
}

function actionContent(action: CorrectiveInput | null): string {
  return JSON.stringify([
    [...(action?.answerIds ?? [])].sort(),
    action?.note.trim() ?? "",
  ]);
}

const NO_ACTION = actionContent(null);

function draftFails(form: FormContext, draft: EntryDraft): boolean {
  const { result } = evaluateAnswerDraft(
    form.definition,
    form.limits,
    draft.values,
  );
  return result === RECORD_RESULT.FAIL;
}

function fieldIdsOf(form: FormContext): string[] {
  return form.definition.fields.map((field) => field.id);
}

/** An action left on a draft that doesn't fail is not part of the answer. */
function changedFromBase(
  held: EntryDraft & Pick<HeldDraft, "base">,
  fieldIds: readonly string[],
  fails: boolean,
): boolean {
  return (
    differingIds(fieldIds, held.values, held.base).length > 0 ||
    (fails &&
      actionContent(held) !== actionContent(held.base?.corrective ?? null))
  );
}

export function isTyped(form: FormContext, held: HeldDraft): boolean {
  return changedFromBase(held, fieldIdsOf(form), draftFails(form, held));
}

/** `isTyped` once the check's form has left the day: the saved answers say whether it failed. */
export function wasTyped(held: EntryDraft & Pick<HeldDraft, "base">): boolean {
  const failed = Object.values(held.base?.values ?? {}).some(
    (answer) => "fails" in answer && answer.fails,
  );
  return changedFromBase(held, Object.keys(held.values), failed);
}

export function differingFields(
  form: FormContext,
  draft: EntryDraft,
  record: SavedRecord,
): string[] {
  return differingIds(fieldIdsOf(form), draft.values, record);
}

export function draftState(
  form: FormContext,
  held: HeldDraft,
  current: SavedRecord | null,
): "mine" | "clash" | "superseded" {
  if (held.base?.recordedAt === current?.recordedAt) return "mine";
  if (!isTyped(form, held)) return "superseded";
  if (!current) return "mine";

  const action = actionContent(held);
  const isSame =
    differingFields(form, held, current).length === 0 &&
    (!draftFails(form, held) ||
      action === NO_ACTION ||
      action === actionContent(current.corrective));
  return isSame ? "superseded" : "clash";
}

/** A held draft stays shown whatever its state: swapping it would change the text mid-typing. */
export function entryView(
  form: FormContext,
  held: HeldDraft | undefined,
  current: SavedRecord | null,
  isSaving: boolean,
): {
  shown: EntryDraft;
  isTyped: boolean;
  clash: SavedRecord | null;
  /** A later record has the same answers, or mine were typed back: Save has nothing to add. */
  isSuperseded: boolean;
} {
  if (!held) {
    return {
      shown: draftFromRecord(form, current),
      isTyped: false,
      clash: null,
      isSuperseded: false,
    };
  }
  const state = draftState(form, held, current);
  return {
    shown: held,
    isTyped: (isSaving || state !== "superseded") && isTyped(form, held),
    clash: state === "clash" && !isSaving ? current : null,
    isSuperseded: state === "superseded" && current !== null && !isSaving,
  };
}

/** A colleague's record as it was saved: nothing typed, or typed back again. */
export function isUneditedTheirs(
  form: FormContext,
  held: HeldDraft | undefined,
  checkItem: TodayCheckItem,
  currentUserId: string,
): boolean {
  return (
    !(held && isTyped(form, held)) &&
    savedRecord(checkItem) !== null &&
    checkItem.completedBy?.id !== currentUserId
  );
}

function checksByKey(day: TodayDay) {
  return new Map([
    ...[...day.todo, ...day.later, ...day.done].flatMap((group) =>
      group.checks.map(
        ({ key, checkItem }) => [key, { checkItem, form: group.form }] as const,
      ),
    ),
    ...day.entries.map((entry) => [entry.key, entry] as const),
  ]);
}

/** Runs when data arrives or focus leaves the form or list; on typing it would swap the text. */
export function settleDrafts(
  drafts: HeldDrafts,
  day: TodayDay,
  options: {
    scope: string;
    saving: ReadonlySet<string>;
    /** The check being typed in. */
    typingIn: string | null;
    separator: string;
  },
): { drafts: HeldDrafts; lostIn: string[] } {
  const { scope, saving, typingIn, separator } = options;
  const checks = checksByKey(day);
  const removed = new Set<string>();
  const lostIn = new Set<string>();

  for (const [key, held] of Object.entries(drafts)) {
    if (held.scope !== scope || saving.has(key)) continue;

    const check = checks.get(key);
    if (!check) {
      removed.add(key);
      if (wasTyped(held)) lostIn.add(held.groupKey);
    } else if (check.form) {
      const form = {
        definition: check.form.definition,
        limits: check.checkItem.resolvedLimits,
        separator,
      };
      // Dropped, "3" on the way to "3,8" would go on as an edit of their record.
      if (key === typingIn && isTyped(form, held)) continue;
      const current = savedRecord(check.checkItem);
      if (draftState(form, held, current) === "superseded") removed.add(key);
    }
  }

  return {
    drafts:
      removed.size === 0
        ? drafts
        : Object.fromEntries(
            Object.entries(drafts).filter(([key]) => !removed.has(key)),
          ),
    lostIn: [...lostIn],
  };
}
