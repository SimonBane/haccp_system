"use client";

import { useMutationState } from "@tanstack/react-query";
import { useState } from "react";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useApiErrorToast } from "@/lib/api/use-api-error-toast";
import { correctiveFields } from "../lib/corrective-action";
import { savedRecord } from "../lib/entry-draft";
import { omitKeys } from "../lib/omit-keys";
import { runSaves, type CheckSave, type SaveFailure } from "../lib/save-round";
import { pendingSaves, savedKeyOf, savingKeys } from "../lib/today-saves";
import { useMountedRef } from "./use-mounted-ref";
import { useTodayMutations } from "./use-today-mutations";

const NO_KEYS: ReadonlySet<string> = new Set();

/** The saves of the checks on Today: which are under way, and which failed. */
export function useTodaySaves({
  date,
  currentUserId,
}: {
  date: string;
  currentUserId: string;
}): {
  saving: ReadonlySet<string>;
  failures: Record<string, SaveFailure>;
  /** Resolves with the keys that were saved. `onSaved` gets them in the render that ends the save. */
  save: (
    saves: CheckSave[],
    onSaved: (keys: string[]) => void,
  ) => Promise<string[]>;
  dismiss: (keys: readonly string[]) => void;
} {
  const { locationId } = useLocation();
  const showApiError = useApiErrorToast();
  const mountedRef = useMountedRef();
  const { createRecord, updateRecord, reloadDay } =
    useTodayMutations(currentUserId);
  const runCreate = createRecord.mutateAsync;
  const runUpdate = updateRecord.mutateAsync;

  const [failures, setFailures] = useState<Record<string, SaveFailure>>({});
  const [sending, setSending] = useState(NO_KEYS);
  const pending = useMutationState({
    filters: pendingSaves(locationId),
    select: savedKeyOf,
  });

  // In state, because a new object means that the saves have changed.
  const [lastSaving, setLastSaving] = useState(NO_KEYS);
  const saving = savingKeys(lastSaving, sending, pending);
  if (saving !== lastSaving) setLastSaving(saving);

  /** A voided check reactivates its existing record; only an unrecorded one is created. */
  const send = async ({ check, values, corrective }: CheckSave) => {
    const { key, checkItem } = check;
    const input = {
      key,
      date: checkItem.date,
      seenRecordedAt: savedRecord(checkItem)?.recordedAt ?? null,
      values,
      ...correctiveFields(corrective),
    };
    return checkItem.recordId
      ? runUpdate({ ...input, recordId: checkItem.recordId })
      : runCreate({ ...input, occurrenceId: key });
  };

  const dismiss = (keys: readonly string[]) =>
    setFailures((current) => omitKeys(current, keys));

  const save = async (
    saves: CheckSave[],
    onSaved: (keys: string[]) => void,
  ) => {
    const keys = saves.map(({ check }) => check.key);
    setSending((current) => new Set([...current, ...keys]));
    dismiss(keys);

    const round = await runSaves(saves, {
      send,
      reload: () => reloadDay(date),
    });

    // All in one render, so the person's own record never shows as a colleague's.
    setSending(
      (current) => new Set([...current].filter((key) => !keys.includes(key))),
    );
    setFailures((current) => ({ ...current, ...round.failures }));
    onSaved(round.savedKeys);
    // Today was left, and the form that would show it with it.
    if (round.error && !mountedRef.current) showApiError(round.error);
    return round.savedKeys;
  };

  return { saving, failures, save, dismiss };
}
