import {
  CORRECTIVE_ACTION_MAX_LENGTH,
  type CorrectiveInput,
  type CheckRecordInput,
  type TodayCheckItem,
} from "@haccp/shared";

export const NOTES_MAX_LENGTH = CORRECTIVE_ACTION_MAX_LENGTH;

export function savedCorrective(
  checkItem: Pick<TodayCheckItem, "corrective">,
): CorrectiveInput | null {
  return checkItem.corrective
    ? {
        answerIds: checkItem.corrective.answers.map((answer) => answer.id),
        note: checkItem.corrective.note ?? "",
      }
    : null;
}

export function correctiveFields(
  corrective: CorrectiveInput | undefined,
): Pick<CheckRecordInput, "correctiveNote" | "correctiveAnswerIds"> {
  if (!corrective) return {};
  return {
    correctiveNote: corrective.note.trim() || undefined,
    correctiveAnswerIds:
      corrective.answerIds.length > 0 ? [...corrective.answerIds] : undefined,
  };
}
