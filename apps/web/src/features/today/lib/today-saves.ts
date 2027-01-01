import type { CheckRecordResponse, TodayResponse } from "@haccp/shared";
import type {
  Mutation,
  MutationFilters,
  QueryClient,
  UseMutationOptions,
} from "@tanstack/react-query";
import { markChanged } from "@/lib/api/last-change";
import { queryKeys } from "@/lib/api/query-keys";
import { withSaveLimit } from "@/lib/api/save-limit";
import { applyServerRecord, restoreItem } from "./optimistic";

type SaveContext = { previous: TodayResponse | undefined };

export function isSavingToday(
  queryClient: QueryClient,
  locationId: string,
): boolean {
  return (
    queryClient.isMutating({ mutationKey: queryKeys.todaySaves(locationId) }) >
    0
  );
}

export function pendingSaves(locationId: string): MutationFilters {
  return { mutationKey: queryKeys.todaySaves(locationId), status: "pending" };
}

/** Null for a new "Anytime" entry. */
export function savedKeyOf(mutation: Mutation): string | null {
  const variables = mutation.state.variables as
    | { key: string | null }
    | undefined;
  return variables?.key ?? null;
}

/** Returns `previous` while its contents stay the same, since a new object makes the drafts settle. */
export function savingKeys(
  previous: ReadonlySet<string>,
  sending: ReadonlySet<string>,
  pending: readonly (string | null)[],
): ReadonlySet<string> {
  const keys = new Set(sending);
  for (const key of pending) if (key !== null) keys.add(key);
  const isSame =
    keys.size === previous.size && [...keys].every((key) => previous.has(key));
  return isSame ? previous : keys;
}

/** Saves that end at the same moment all still count as pending, so counting can't tell which is last. */
const settledSaves = new WeakSet<object>();

function othersUnderWay(queryClient: QueryClient, locationId: string): boolean {
  return queryClient
    .getMutationCache()
    .findAll(pendingSaves(locationId))
    .some(({ state: { context } }) => {
      const save = context as SaveContext | undefined;
      return !save || !settledSaves.has(save);
    });
}

/** `key` is null for a new "Anytime" entry, which has no item to patch yet. */
export function todaySaveOptions<
  V extends { key: string | null; date: string },
>(
  queryClient: QueryClient,
  locationId: string,
  {
    send,
    patch,
  }: {
    send: (input: V, signal: AbortSignal) => Promise<CheckRecordResponse>;
    /** Shown until the API has answered. */
    patch?: (
      day: TodayResponse | undefined,
      input: V,
    ) => TodayResponse | undefined;
  },
): UseMutationOptions<CheckRecordResponse, Error, V, SaveContext> {
  const update = (
    { key, date }: V,
    change: (
      day: TodayResponse | undefined,
      key: string,
    ) => TodayResponse | undefined,
  ) => {
    if (key === null) return;
    queryClient.setQueryData<TodayResponse>(
      queryKeys.today(locationId, date),
      (day) => change(day, key),
    );
  };

  return {
    mutationKey: queryKeys.todaySaves(locationId),
    // Paused while offline, a save would look done.
    networkMode: "always",
    meta: { handlesError: true },
    mutationFn: (input) => withSaveLimit((signal) => send(input, signal)),
    onMutate: async (input) => {
      const queryKey = queryKeys.today(locationId, input.date);
      // A reload in flight could put the day as it was over the mark.
      await queryClient.cancelQueries({ queryKey, exact: true });
      const previous = queryClient.getQueryData<TodayResponse>(queryKey);
      if (patch) update(input, (day) => patch(day, input));
      return { previous };
    },
    onSuccess: (record, input) =>
      update(input, (day, key) => applyServerRecord(day, key, record)),
    onError: (_error, input, context) =>
      update(input, (day, key) => restoreItem(day, key, context?.previous)),
    onSettled: (_record, _error, _input, context) => {
      if (context) settledSaves.add(context);
      if (othersUnderWay(queryClient, locationId)) return;
      markChanged(
        queryClient,
        queryKeys.todayByLocation(locationId),
        queryKeys.records(locationId),
      );
      // Every date: Today also reads yesterday's checks, so one cached day is not enough.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.todayByLocation(locationId),
      });
      // Every cached range, page and filter of Records may now hold a stale row.
      const records = { queryKey: queryKeys.records(locationId) };
      // A reload from before this save would count its old rows as new.
      void queryClient
        .cancelQueries(records)
        .then(() => queryClient.invalidateQueries(records));
    },
  };
}

function savesFinished(
  queryClient: QueryClient,
  locationId: string,
): Promise<void> {
  if (!isSavingToday(queryClient, locationId)) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = queryClient.getMutationCache().subscribe(() => {
      if (isSavingToday(queryClient, locationId)) return;
      unsubscribe();
      resolve();
    });
  });
}

/** Rejects when the day can't be reloaded, and joins a reload already running. */
export async function reloadToday(
  queryClient: QueryClient,
  locationId: string,
  date: string,
): Promise<void> {
  // A save that starts meanwhile cancels the reload, which then resolves with the old day.
  do {
    await savesFinished(queryClient, locationId);
    // Offline, a reload waits for the connection without an error.
    await withSaveLimit(() =>
      queryClient.refetchQueries(
        { queryKey: queryKeys.today(locationId, date), exact: true },
        { throwOnError: true, cancelRefetch: false },
      ),
    );
  } while (isSavingToday(queryClient, locationId));
}
