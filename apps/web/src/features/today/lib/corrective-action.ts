import {
  CORRECTIVE_ACTION_MAX_LENGTH,
  type CorrectiveInput,
  type TaskRecordInput,
  type TodayTaskItem,
} from "@haccp/shared";

export const NOTES_MAX_LENGTH = CORRECTIVE_ACTION_MAX_LENGTH;

export function savedCorrective(
  task: Pick<TodayTaskItem, "corrective">,
): CorrectiveInput | null {
  return task.corrective
    ? {
        answerIds: task.corrective.answers.map((answer) => answer.id),
        note: task.corrective.note ?? "",
      }
    : null;
}

export function correctiveFields(
  corrective: CorrectiveInput | undefined,
): Pick<TaskRecordInput, "correctiveNote" | "correctiveAnswerIds"> {
  if (!corrective) return {};
  return {
    correctiveNote: corrective.note.trim() || undefined,
    correctiveAnswerIds:
      corrective.answerIds.length > 0 ? [...corrective.answerIds] : undefined,
  };
}
