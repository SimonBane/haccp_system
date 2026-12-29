import type {
  CheckRecordResponse,
  FormDefinition,
  TodayCheckItem,
  TodayResponse,
} from "@haccp/shared";
import {
  MutationObserver,
  QueryClient,
  QueryObserver,
} from "@tanstack/react-query";
import { queryKeys } from "@/lib/api/query-keys";
import { applyOptimisticRecord } from "./optimistic";
import { todaySaveOptions } from "./today-saves";

export const LOCATION = "0198f3a0-0000-7000-8000-000000000001";
export const DATE = "2026-01-15";
const USER = "ada";
const VERSION = "version";
/** Far from the device's clock, which the marks are made with. */
export const SAVED_AT = "2026-01-15T07:00:00.000Z";

const CLEANING: FormDefinition = {
  correctiveAction: "optional",
  fields: [
    { id: "cleaned", type: "checkbox", label: "Cleaned", required: true },
  ],
};

const VALUES = { cleaned: { type: "checkbox", value: true } } as const;

function item(key: string, done = false): TodayCheckItem {
  return {
    kind: "scheduled",
    occurrenceId: key,
    recordId: done ? `record-${key}` : null,
    checkScheduleId: "schedule",
    title: "Cleaning",
    checkVersionId: VERSION,
    targetId: null,
    targetName: null,
    targetKind: null,
    area: null,
    resolvedLimits: {},
    scheduledTime: "07:00",
    timeSlot: "morning",
    date: DATE,
    availableAt: "2026-01-15T00:00:00.000Z",
    dueAt: null,
    recordState: done ? "active" : "none",
    status: done ? "completed" : "pending",
    completedAt: done ? SAVED_AT : null,
    completedBy: null,
    result: done ? "not_evaluated" : null,
    values: done ? VALUES : null,
    corrective: null,
  };
}

const KEYS = ["a", "b", "c"];

/** The day as the server has it, with the given items done. */
export function day(...done: string[]): TodayResponse {
  return {
    date: DATE,
    locationId: LOCATION,
    currentUserId: USER,
    checkVersions: {
      [VERSION]: {
        id: VERSION,
        checkId: "check",
        checkName: "Cleaning",
        category: "hygiene",
        appliesTo: "per_item",
        onDemand: false,
        version: 1,
        publishedAt: "2026-01-01T00:00:00.000Z",
        definition: CLEANING,
      },
    },
    sections: {
      morning: KEYS.map((key) => item(key, done.includes(key))),
      afternoon: [],
      evening: [],
    },
    onDemand: { checks: [], items: [], entries: [] },
  };
}

export function record(key: string): CheckRecordResponse {
  return {
    id: `record-${key}`,
    kind: "scheduled",
    occurrenceId: key,
    checkScheduleId: "schedule",
    checkVersionId: VERSION,
    entryDate: DATE,
    entryTime: "07:00",
    active: true,
    createdAt: SAVED_AT,
    createdByUserId: USER,
    recordedAt: SAVED_AT,
    recordedByUserId: USER,
    voidedAt: null,
    voidedByUserId: null,
    result: "not_evaluated",
    values: VALUES,
    corrective: null,
  };
}

export const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

type Request<T> = { answer: (value: T) => void; fail: (error?: Error) => void };

/** Requests answered by hand. */
export function requestLog<T>() {
  const log: Request<T>[] = [];
  const send = () =>
    new Promise<T>((answer, reject) =>
      log.push({
        answer,
        fail: (error = new Error("down")) => reject(error),
      }),
    );
  return { log, send };
}

/** A day's query on screen, asking through `send`. */
export function watchDay(
  client: QueryClient,
  queryKey: readonly string[],
  send: () => Promise<TodayResponse>,
) {
  const observer = new QueryObserver<TodayResponse>(client, {
    queryKey,
    queryFn: send,
    retry: false,
    staleTime: 15_000,
  });
  observer.subscribe(() => {});
  return observer;
}

/** Today on screen, loaded, with its reloads and saves answered by hand. */
export async function loaded(...done: string[]) {
  const client = new QueryClient();
  const reads = requestLog<TodayResponse>();
  const sends = requestLog<CheckRecordResponse>();
  const queryKey = queryKeys.today(LOCATION, DATE);
  const observer = watchDay(client, queryKey, reads.send);
  reads.log[0]?.answer(day(...done));
  await settled();

  // One observer for a whole round, as in the hook.
  const saves = new MutationObserver(
    client,
    todaySaveOptions<{ key: string; date: string }>(client, LOCATION, {
      send: sends.send,
      patch: (current, { key }) =>
        applyOptimisticRecord(
          current,
          { key, values: { cleaned: true } },
          USER,
        ),
    }),
  );
  const newEntry = new MutationObserver(
    client,
    todaySaveOptions<{ key: null; date: string }>(client, LOCATION, {
      send: sends.send,
    }),
  );

  const data = () => client.getQueryData<TodayResponse>(queryKey);
  const items = () => data()?.sections.morning ?? [];

  return {
    client,
    observer,
    send: reads.send,
    reads: reads.log,
    sends: sends.log,
    data,
    item: (key: string) => items().find((one) => one.occurrenceId === key),
    doneKeys: () =>
      items()
        .filter((one) => one.recordState === "active")
        .map((one) => one.occurrenceId),
    save: async (...keys: string[]) => {
      for (const key of keys) {
        void saves.mutate({ key, date: DATE }).catch(() => {});
      }
      await settled();
    },
    saveEntry: async () => {
      void newEntry.mutate({ key: null, date: DATE }).catch(() => {});
      await settled();
    },
  };
}
