import type {
  CheckVersionSummaryMap,
  CheckRecordInput,
  CheckRecordResponse,
  TodayResponse,
  TodayCheckItem,
} from "@haccp/shared";
import {
  buildAnswerSchema,
  deriveTodayCheckStatusFromOccurrence,
  evaluateAnswers,
  RECORD_KIND,
  RECORD_RESULT,
  RECORD_STATE,
  resolveCorrective,
  currentInstant,
  instantToIso,
} from "@haccp/shared";
import { flatTodayChecks, todayItemKey } from "./today-grouping";

/** Cache patches that return the same reference on a no-op so React Query does not notify. */

/** `key` is the Today item key: the occurrence id, or the record id for an on-demand entry. */
export type RecordMutationInput = { key: string } & CheckRecordInput;

function patchItems(
  response: TodayResponse | undefined,
  key: string,
  patch: (checkItem: TodayCheckItem) => TodayCheckItem | null,
): TodayResponse | undefined {
  if (!response) return response;

  let matched = false;
  const patchList = (items: TodayCheckItem[]) =>
    items.flatMap((item) => {
      if (todayItemKey(item) !== key) return [item];
      matched = true;
      const next = patch(item);
      return next === null ? [] : [next];
    });

  const sections = {
    morning: patchList(response.sections.morning),
    afternoon: patchList(response.sections.afternoon),
    evening: patchList(response.sections.evening),
  };
  const entries = patchList(response.onDemand.entries);

  return matched
    ? { ...response, sections, onDemand: { ...response.onDemand, entries } }
    : response;
}

function optimisticUser(currentUserId: string): TodayCheckItem["completedBy"] {
  return { id: currentUserId, firstName: "", lastName: "" };
}

type Judged = Pick<TodayCheckItem, "result" | "values" | "corrective">;

const UNJUDGED: Judged = { result: null, values: null, corrective: null };

/** The server's own judgement, run locally; answers it would reject are left for it to report. */
function judge(
  checkItem: TodayCheckItem,
  input: RecordMutationInput,
  checkVersions: CheckVersionSummaryMap,
): Judged {
  const definition = checkVersions[checkItem.checkVersionId]?.definition;
  if (!definition) return UNJUDGED;

  const parsed = buildAnswerSchema(definition).safeParse(input.values);
  if (!parsed.success) return UNJUDGED;

  const evaluated = evaluateAnswers(
    definition,
    checkItem.resolvedLimits,
    parsed.data,
  );
  if (evaluated.result !== RECORD_RESULT.FAIL) {
    return { ...UNJUDGED, result: evaluated.result, values: evaluated.values };
  }

  const corrective = resolveCorrective(definition, {
    answerIds: input.correctiveAnswerIds ?? [],
    note: input.correctiveNote ?? "",
  });

  return {
    result: evaluated.result,
    values: evaluated.values,
    corrective: { answers: corrective.answers, note: corrective.note },
  };
}

/** Shared by both the create (POST, unrecorded) and update (PUT, edit/reactivate) mutations — both land the item in the same active state. */
export function applyOptimisticRecord(
  response: TodayResponse | undefined,
  input: RecordMutationInput,
  currentUserId: string,
  now: Temporal.Instant = currentInstant(),
): TodayResponse | undefined {
  return patchItems(response, input.key, (checkItem) => ({
    ...checkItem,
    ...judge(checkItem, input, response?.checkVersions ?? {}),
    recordState: RECORD_STATE.ACTIVE,
    status: "completed",
    completedAt: instantToIso(now),
    completedBy: optimisticUser(currentUserId),
  }));
}

/** An undone on-demand entry leaves Today; a scheduled check goes back to waiting. */
export function applyOptimisticVoid(
  response: TodayResponse | undefined,
  key: string,
  now: Temporal.Instant = currentInstant(),
): TodayResponse | undefined {
  return patchItems(response, key, (checkItem) =>
    checkItem.kind === RECORD_KIND.ON_DEMAND
      ? null
      : {
          ...checkItem,
          ...UNJUDGED,
          recordState: RECORD_STATE.VOIDED,
          status: deriveTodayCheckStatusFromOccurrence({
            recordState: RECORD_STATE.NONE,
            availableAt: Temporal.Instant.from(checkItem.availableAt),
            dueAt:
              checkItem.dueAt === null
                ? null
                : Temporal.Instant.from(checkItem.dueAt),
            now,
          }),
          completedAt: null,
          completedBy: null,
        },
  );
}

/** Replaces the device's guess, whose clock must never be sent as the time seen. */
export function applyServerRecord(
  response: TodayResponse | undefined,
  key: string,
  record: CheckRecordResponse,
): TodayResponse | undefined {
  // The answer to an undo: its item has no record to show.
  if (!record.active) return response;
  return patchItems(response, key, (checkItem) => ({
    ...checkItem,
    recordId: record.id,
    completedAt: record.recordedAt,
    result: record.result,
    values: record.values,
    corrective: record.corrective,
  }));
}

/** Puts back one item as it was, so the marks of other saves stay. */
export function restoreItem(
  response: TodayResponse | undefined,
  key: string,
  previous: TodayResponse | undefined,
): TodayResponse | undefined {
  if (!previous) return response;
  const before = [
    ...flatTodayChecks(previous),
    ...previous.onDemand.entries,
  ].find((item) => todayItemKey(item) === key);
  return before ? patchItems(response, key, () => before) : response;
}
