import {
  correctiveText,
  type FormDefinition,
  type TodayCheckItem,
} from "@haccp/shared";
import {
  describeAnswers,
  type AnswerFormatters,
  type AnswerLine,
} from "@/features/checks/lib/answer-summary";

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
