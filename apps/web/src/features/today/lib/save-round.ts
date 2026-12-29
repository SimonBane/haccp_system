import {
  API_ERROR_CODE,
  type AnswersInput,
  type CorrectiveInput,
} from "@haccp/shared";
import { ApiRequestError } from "@/lib/api/api-utils";
import { correctiveFields } from "./corrective-action";
import { savedRecord } from "./entry-draft";
import type { RecordMutationInput } from "./optimistic";
import type { TodayCheck } from "./today-day";

export type CheckSave = {
  check: TodayCheck;
  values: AnswersInput;
  corrective?: CorrectiveInput;
};

/** `recordedAt` is the record on screen when it failed, as the API's text. */
export type SaveFailure = { error: Error; recordedAt: string | null };

function recordedAtOf(check: TodayCheck): string | null {
  return savedRecord(check.checkItem)?.recordedAt ?? null;
}

export type CreateRecordInput = RecordMutationInput & {
  occurrenceId: string;
  date: string;
};
export type UpdateRecordInput = RecordMutationInput & {
  recordId: string;
  date: string;
};

/** An undone record is updated, which brings it back; only a check without one gets a new record. */
export function saveRequest({
  check,
  values,
  corrective,
}: CheckSave):
  | { method: "POST"; input: CreateRecordInput }
  | { method: "PUT"; input: UpdateRecordInput } {
  const { key, checkItem } = check;
  const input = {
    key,
    date: checkItem.date,
    seenRecordedAt: recordedAtOf(check),
    values,
    ...correctiveFields(corrective),
  };
  return checkItem.recordId
    ? { method: "PUT", input: { ...input, recordId: checkItem.recordId } }
    : { method: "POST", input: { ...input, occurrenceId: key } };
}

export function asError(reason: unknown): Error {
  return reason instanceof Error
    ? reason
    : new Error("The save failed", { cause: reason });
}

/** The API knows of a record the person hasn't seen. */
function isRefusal(error: Error): boolean {
  return (
    error instanceof ApiRequestError &&
    error.code === API_ERROR_CODE.CHECK_RECORD_ALREADY_EXISTS
  );
}

/** One press of Save or Done. Never rejects, so the hook that calls it needs no `finally`. */
export async function runSaves(
  saves: CheckSave[],
  {
    send,
    reload,
  }: {
    send: (save: CheckSave) => Promise<unknown>;
    reload: () => Promise<void>;
  },
): Promise<{
  savedKeys: string[];
  failures: Record<string, SaveFailure>;
  /** The first that failed or was refused, for when no form is left to show it. */
  error: Error | null;
}> {
  const savedKeys: string[] = [];
  const failures: Record<string, SaveFailure> = {};
  const refused: TodayCheck[] = [];
  let firstError: Error | null = null;

  const fail = (check: TodayCheck, error: Error) => {
    failures[check.key] = { error, recordedAt: recordedAtOf(check) };
  };

  const results = await Promise.allSettled(
    saves.map(async (save) => send(save)),
  );
  for (const [index, { check }] of saves.entries()) {
    const result = results[index];
    if (result?.status !== "rejected") {
      savedKeys.push(check.key);
      continue;
    }
    const error = asError(result.reason);
    firstError ??= error;
    if (isRefusal(error)) refused.push(check);
    else fail(check, error);
  }

  if (refused.length > 0) {
    try {
      // Brings the record they were refused for, which the form then shows.
      await reload();
    } catch (reason) {
      for (const check of refused) fail(check, asError(reason));
    }
  }

  return { savedKeys, failures, error: firstError };
}

/** Null once the check's record is another one: the server had saved it, or a colleague did. */
export function shownFailure(
  failures: Record<string, SaveFailure>,
  check: TodayCheck,
): Error | null {
  const failure = failures[check.key];
  return failure && failure.recordedAt === recordedAtOf(check)
    ? failure.error
    : null;
}

/** A list shows one error for all its rows. */
export function firstFailure(
  failures: Record<string, SaveFailure>,
  checks: readonly TodayCheck[],
): Error | null {
  for (const check of checks) {
    const error = shownFailure(failures, check);
    if (error) return error;
  }
  return null;
}
