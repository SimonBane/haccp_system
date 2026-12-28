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
import { afterEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/lib/api/query-keys";
import { applyOptimisticRecord } from "./optimistic";
import {
  isSavingToday,
  pendingSaves,
  reloadToday,
  savedKeyOf,
  savingKeys,
  todaySaveOptions,
} from "./today-saves";

const LOCATION = "site";
const DATE = "2026-01-15";
const USER = "ada";
const VERSION = "version";
/** Far from the device's clock, which the marks are made with. */
const SAVED_AT = "2026-01-15T07:00:00.000Z";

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
function day(...done: string[]): TodayResponse {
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

function record(key: string): CheckRecordResponse {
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

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

type Request<T> = { answer: (value: T) => void; fail: (error?: Error) => void };

/** Requests answered by hand. */
function requestLog<T>() {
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

/** Today on screen, loaded, with its reloads and saves answered by hand. */
async function loaded(...done: string[]) {
  const client = new QueryClient();
  const reads = requestLog<TodayResponse>();
  const sends = requestLog<CheckRecordResponse>();
  const queryKey = queryKeys.today(LOCATION, DATE);
  new QueryObserver<TodayResponse>(client, {
    queryKey,
    queryFn: reads.send,
    retry: false,
  }).subscribe(() => {});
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("todaySaveOptions", () => {
  it("puts back only the item that failed", async () => {
    const { sends, doneKeys, save } = await loaded();

    await save("a", "b", "c");
    expect(doneKeys()).toEqual(["a", "b", "c"]);

    sends[0]?.fail();
    sends[1]?.answer(record("b"));
    sends[2]?.fail();
    await settled();

    expect(doneKeys()).toEqual(["b"]);
  });

  it("keeps another save's mark when a later one fails", async () => {
    const { sends, doneKeys, save } = await loaded();

    await save("a");
    await save("b");
    sends[1]?.fail();
    await settled();
    expect(doneKeys()).toEqual(["a"]);

    sends[0]?.answer(record("a"));
    await settled();
    expect(doneKeys()).toEqual(["a"]);
  });

  it("takes the server's id and time after a save", async () => {
    const { sends, item: shown, save } = await loaded();

    await save("a");
    expect(shown("a")?.completedAt).not.toBe(SAVED_AT);

    sends[0]?.answer(record("a"));
    await settled();

    expect(shown("a")).toMatchObject({
      recordId: "record-a",
      completedAt: SAVED_AT,
    });
  });

  it("reloads once, after the last save of a round", async () => {
    const { client, reads, sends, save } = await loaded();

    await save("a", "b", "c");
    sends[2]?.answer(record("c"));
    await settled();
    sends[0]?.fail();
    await settled();
    expect(reads).toHaveLength(1);
    expect(isSavingToday(client, LOCATION)).toBe(true);

    sends[1]?.answer(record("b"));
    await settled();
    expect(reads).toHaveLength(2);
    expect(isSavingToday(client, LOCATION)).toBe(false);
  });

  it("still reloads once when the whole round ends at the same moment", async () => {
    const { reads, sends, save } = await loaded();

    await save("a", "b", "c");
    for (const send of sends) send.fail();
    await settled();

    expect(reads).toHaveLength(2);
  });

  it("doesn't bring a done check back when an old reload was under way", async () => {
    const { client, reads, sends, doneKeys, save } = await loaded();

    void client.refetchQueries({ queryKey: queryKeys.today(LOCATION, DATE) });
    expect(reads).toHaveLength(2);
    await save("a");
    reads[1]?.answer(day());
    await settled();
    expect(doneKeys()).toEqual(["a"]);

    sends[0]?.answer(record("a"));
    await settled();
    expect(doneKeys()).toEqual(["a"]);
  });

  it("sends nothing without a connection, and takes the mark back", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const { sends, doneKeys, save } = await loaded();

    await save("a", "b");

    expect(sends).toHaveLength(0);
    expect(doneKeys()).toEqual([]);
  });

  it("leaves the day alone until a new entry has been saved", async () => {
    const { reads, sends, data, saveEntry } = await loaded("a");
    const before = data();

    await saveEntry();
    sends[0]?.answer(record("entry"));
    await settled();

    expect(data()).toBe(before);
    expect(reads).toHaveLength(2);
  });
});

describe("reloadToday", () => {
  it("joins the reload that the last save started", async () => {
    const { client, reads, sends, save, doneKeys } = await loaded();
    await save("a");
    sends[0]?.fail();
    await settled();

    const reload = reloadToday(client, LOCATION, DATE);
    await settled();
    expect(reads).toHaveLength(2);

    reads[1]?.answer(day("a"));
    await reload;
    expect(doneKeys()).toEqual(["a"]);
  });

  it("rejects when the reload fails", async () => {
    const { client, reads } = await loaded();
    const down = new Error("down");

    const reload = reloadToday(client, LOCATION, DATE);
    const outcome = expect(reload).rejects.toBe(down);
    await settled();
    reads[1]?.fail(down);

    await outcome;
  });

  it("rejects without a connection, instead of waiting for one", async () => {
    const { client } = await loaded();
    vi.stubGlobal("navigator", { onLine: false });

    await expect(reloadToday(client, LOCATION, DATE)).rejects.toMatchObject({
      kind: "network",
    });
  });

  it("waits for the saves under way", async () => {
    const { client, reads, sends, save, doneKeys } = await loaded();
    await save("a");

    const reload = reloadToday(client, LOCATION, DATE);
    await settled();
    expect(reads).toHaveLength(1);

    sends[0]?.answer(record("a"));
    await settled();
    expect(reads).toHaveLength(2);
    reads[1]?.answer(day("a"));
    await reload;
    expect(doneKeys()).toEqual(["a"]);
  });

  it("starts again when a new save cancelled it", async () => {
    const { client, reads, sends, save, doneKeys } = await loaded();
    const finished = vi.fn();
    const reload = reloadToday(client, LOCATION, DATE).then(finished);
    await settled();
    expect(reads).toHaveLength(2);

    await save("a");
    expect(finished).not.toHaveBeenCalled();

    sends[0]?.answer(record("a"));
    await settled();
    reads[2]?.answer(day("a", "b"));
    await reload;
    expect(reads).toHaveLength(3);
    expect(doneKeys()).toEqual(["a", "b"]);
  });
});

describe("savingKeys", () => {
  const nothing: ReadonlySet<string> = new Set();

  it("includes a save this page didn't start, and drops it when it ends", async () => {
    const { client, sends, save, saveEntry } = await loaded();
    const pending = () =>
      client.getMutationCache().findAll(pendingSaves(LOCATION)).map(savedKeyOf);

    await save("a", "b");
    await saveEntry();
    expect([...savingKeys(nothing, nothing, pending())]).toEqual(["a", "b"]);

    sends[0]?.answer(record("a"));
    await settled();
    expect([...savingKeys(nothing, nothing, pending())]).toEqual(["b"]);
  });

  it("stays the same object until its contents change", () => {
    const sending = savingKeys(nothing, new Set(["a"]), []);

    expect(savingKeys(sending, new Set(["a"]), ["a", null])).toBe(sending);
    expect(savingKeys(sending, nothing, ["a"])).toBe(sending);
    expect([...savingKeys(sending, nothing, ["b"])]).toEqual(["b"]);
    expect(savingKeys(nothing, new Set(), [null])).toBe(nothing);
  });
});
