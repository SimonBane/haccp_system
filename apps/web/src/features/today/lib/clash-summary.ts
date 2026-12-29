import {
  correctiveText,
  FIELD_TYPE,
  RECORD_RESULT,
  resolveCorrective,
  type FormDefinition,
  type TodayCheckItem,
} from "@haccp/shared";
import { evaluateAnswerDraft } from "@/features/checks/lib/answer-draft";
import {
  describeAnswers,
  type AnswerFormatters,
  type AnswerLine,
} from "@/features/checks/lib/answer-summary";
import type { EntryDraft, FormContext } from "./entry-draft";

export type ClashSummary = {
  /** A key under `TodayPage.clash`. */
  sentence: "theirsAnswer" | "theirs" | "yoursAnswer" | "yours";
  /** Null when none is stored. */
  name: string | null;
  /** Goes in the sentence; empty for a form with several questions. */
  answer: string;
  /** Their answers to the questions that differ, for a form with several. */
  lines: AnswerLine[];
  action: string | null;
};

/** What the choice says about the other record. */
export function clashSummary({
  checkItem,
  definition,
  differing,
  currentUserId,
  name,
  format,
}: {
  checkItem: Pick<TodayCheckItem, "values" | "corrective" | "completedBy">;
  definition: FormDefinition;
  /** The fields we answered differently; none when only the corrective action differs. */
  differing: readonly string[];
  currentUserId: string;
  name: string;
  format: AnswerFormatters;
}): ClashSummary {
  const isMine = checkItem.completedBy?.id === currentUserId;
  const isLone = definition.fields.length === 1;
  const lines = describeAnswers(definition, checkItem.values ?? {}, format);
  // Without a difference to show, the person couldn't see what the choice is about.
  const noAction = differing.length === 0 ? format.empty : null;

  return {
    sentence: isLone
      ? isMine
        ? "yoursAnswer"
        : "theirsAnswer"
      : isMine
        ? "yours"
        : "theirs",
    name: name || null,
    answer: isLone ? (lines[0]?.text ?? format.empty) : "",
    lines: isLone
      ? []
      : lines.filter((line) => differing.includes(line.fieldId)),
    action: correctiveText(checkItem.corrective) ?? noAction,
  };
}

type RecordedAnswers = Pick<TodayCheckItem, "values" | "corrective">;

/** What saving the draft would record. */
export function draftAsRecord(
  { definition, limits }: Pick<FormContext, "definition" | "limits">,
  draft: EntryDraft,
): RecordedAnswers {
  const { values, result } = evaluateAnswerDraft(
    definition,
    limits,
    draft.values,
  );
  const fails = result === RECORD_RESULT.FAIL;
  return {
    values,
    corrective: fails ? resolveCorrective(definition, draft) : null,
  };
}

type ComparedAnswer = { text: string; fails: boolean };

export type ComparisonRow = {
  key: string;
  label: string;
  /** A measured value, which the choice is usually about. */
  isReading: boolean;
  current: ComparedAnswer;
  mine: ComparedAnswer;
};

function comparedAnswers(
  definition: FormDefinition,
  record: RecordedAnswers,
  format: AnswerFormatters,
): (fieldId: string) => ComparedAnswer {
  const lines = describeAnswers(definition, record.values ?? {}, format);
  return (fieldId) => {
    const line = lines.find((item) => item.fieldId === fieldId);
    return line
      ? { text: line.text, fails: line.fails }
      : { text: format.empty, fails: false };
  };
}

export type LoneAnswer = ComparedAnswer & { action: string | null };

/** Both records of a form with one question, as they fit on one row. */
export function compareLoneAnswer({
  definition,
  current,
  mine,
  format,
}: {
  definition: FormDefinition;
  current: RecordedAnswers;
  mine: RecordedAnswers;
  format: AnswerFormatters;
}): { current: LoneAnswer; mine: LoneAnswer } {
  const fieldId = definition.fields[0]?.id ?? "";
  const side = (record: RecordedAnswers) => ({
    ...comparedAnswers(definition, record, format)(fieldId),
    action: correctiveText(record.corrective),
  });
  return { current: side(current), mine: side(mine) };
}

/** Null when several people saved the records, so each needs its own name. */
export function sharedName(names: readonly string[]): string | null {
  const [first] = names;
  return first !== undefined && names.every((name) => name === first)
    ? first
    : null;
}

/** Both records' answers beside each other, where they differ. */
export function compareRecords({
  definition,
  current,
  mine,
  differing,
  actionLabel,
  format,
}: {
  definition: FormDefinition;
  current: RecordedAnswers;
  mine: RecordedAnswers;
  differing: readonly string[];
  actionLabel: string;
  format: AnswerFormatters;
}): ComparisonRow[] {
  const isLone = definition.fields.length === 1;
  const currentAnswer = comparedAnswers(definition, current, format);
  const myAnswer = comparedAnswers(definition, mine, format);

  const rows: ComparisonRow[] = definition.fields
    .filter((field) => isLone || differing.includes(field.id))
    .map((field) => ({
      key: field.id,
      label: field.label,
      isReading: field.type === FIELD_TYPE.MEASUREMENT,
      current: currentAnswer(field.id),
      mine: myAnswer(field.id),
    }));

  const currentAction = correctiveText(current.corrective);
  const myAction = correctiveText(mine.corrective);
  if (currentAction !== null || myAction !== null) {
    rows.push({
      key: "action",
      label: actionLabel,
      isReading: false,
      current: { text: currentAction ?? format.empty, fails: false },
      mine: { text: myAction ?? format.empty, fails: false },
    });
  }
  return rows;
}
