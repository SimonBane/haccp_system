import { API_ERROR_CODE, type TodayCheckItem } from "@haccp/shared";
import { describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "@/lib/api/api-utils";
import {
  firstFailure,
  runSaves,
  saveRequest,
  shownFailure,
  type CheckSave,
} from "./save-round";
import type { TodayCheck } from "./today-day";

const SEEN_AT = "2026-01-15T05:10:00.000Z";
const LATER = "2026-01-15T06:20:00.000Z";

function checkItem(
  key: string,
  overrides: Partial<TodayCheckItem>,
): TodayCheckItem {
  return {
    kind: "scheduled",
    occurrenceId: key,
    recordId: null,
    checkScheduleId: "schedule",
    title: "Fridges",
    checkVersionId: "version",
    targetId: null,
    targetName: null,
    targetKind: null,
    area: null,
    resolvedLimits: {},
    scheduledTime: "07:00",
    timeSlot: "morning",
    date: "2026-01-15",
    availableAt: "2026-01-15T00:00:00.000Z",
    dueAt: null,
    recordState: "none",
    status: "pending",
    completedAt: null,
    completedBy: null,
    result: null,
    values: null,
    corrective: null,
    ...overrides,
  };
}

function check(key: string, recordedAt: string | null = null): TodayCheck {
  const isDone = recordedAt !== null;
  return {
    key,
    checkItem: checkItem(
      key,
      isDone ? { recordState: "active", completedAt: recordedAt } : {},
    ),
    status: isDone ? "completed" : "pending",
    isDone,
    isDeviation: false,
  };
}

function saves(...checks: TodayCheck[]): CheckSave[] {
  return checks.map((item) => ({ check: item, values: { cleaned: true } }));
}

const refusal = () =>
  new ApiRequestError("Already recorded", {
    code: API_ERROR_CODE.CHECK_RECORD_ALREADY_EXISTS,
    kind: "api",
    status: 409,
  });

/** Sends that fail for the given keys. */
function sending(errors: Record<string, Error>) {
  return ({ check: { key } }: CheckSave) => {
    const error = errors[key];
    return error ? Promise.reject(error) : Promise.resolve();
  };
}

describe("runSaves", () => {
  it("saves the other rows when one of twelve is refused", async () => {
    const keys = Array.from({ length: 12 }, (_, index) => `row-${index + 1}`);
    const reload = vi.fn(async () => {});

    const round = await runSaves(saves(...keys.map((key) => check(key))), {
      send: sending({ "row-5": refusal() }),
      reload,
    });

    expect(round.savedKeys).toEqual(keys.filter((key) => key !== "row-5"));
    expect(round.failures).toEqual({});
    // With no form left to show the colleague's record, this is what to tell.
    expect(round.error).toMatchObject({
      code: API_ERROR_CODE.CHECK_RECORD_ALREADY_EXISTS,
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reports a refusal only when the reload fails", async () => {
    const down = new Error("down");

    const round = await runSaves(saves(check("a", SEEN_AT), check("b")), {
      send: sending({ a: refusal() }),
      reload: () => Promise.reject(down),
    });

    expect(round).toMatchObject({
      savedKeys: ["b"],
      failures: { a: { error: down, recordedAt: SEEN_AT } },
    });
  });

  it("keeps a failure for each row that failed, and doesn't reload for it", async () => {
    const first = new Error("first");
    const second = new Error("second");
    const reload = vi.fn(async () => {});

    const round = await runSaves(
      saves(check("a"), check("b", SEEN_AT), check("c")),
      { send: sending({ a: first, b: second }), reload },
    );

    expect(round).toEqual({
      savedKeys: ["c"],
      error: first,
      failures: {
        a: { error: first, recordedAt: null },
        b: { error: second, recordedAt: SEEN_AT },
      },
    });
    expect(reload).not.toHaveBeenCalled();
  });

  it("has no error when everything was saved", async () => {
    const round = await runSaves(saves(check("a")), {
      send: sending({}),
      reload: async () => {},
    });

    expect(round).toEqual({ savedKeys: ["a"], failures: {}, error: null });
  });

  it("doesn't reject when a save throws before it is sent", async () => {
    const invalid = new Error("invalid");

    const round = await runSaves(saves(check("a")), {
      send: () => {
        throw invalid;
      },
      reload: () => Promise.resolve(),
    });

    expect(round.failures.a?.error).toBe(invalid);
  });
});

describe("shownFailure", () => {
  const error = new Error("down");

  it("hides a failure once the check shows another record", () => {
    const failures = { a: { error, recordedAt: null } };

    expect(shownFailure(failures, check("a"))).toBe(error);
    // The server had saved it after all.
    expect(shownFailure(failures, check("a", SEEN_AT))).toBeNull();
  });

  it("shows a failed correction until another record takes its place", () => {
    const failures = { a: { error, recordedAt: SEEN_AT } };

    expect(shownFailure(failures, check("a", SEEN_AT))).toBe(error);
    expect(shownFailure(failures, check("a", LATER))).toBeNull();
    expect(shownFailure(failures, check("b", SEEN_AT))).toBeNull();
  });
});

describe("firstFailure", () => {
  it("is the first in the order of the rows, past those no longer shown", () => {
    const first = new Error("first");
    const second = new Error("second");
    const failures = {
      c: { error: second, recordedAt: null },
      b: { error: first, recordedAt: null },
      a: { error: new Error("gone"), recordedAt: null },
    };

    expect(
      firstFailure(failures, [check("a", LATER), check("b"), check("c")]),
    ).toBe(first);
    expect(firstFailure(failures, [check("d")])).toBeNull();
  });
});

describe("saveRequest", () => {
  const request = (overrides: Partial<TodayCheckItem>) =>
    saveRequest({
      check: { ...check("a"), checkItem: checkItem("a", overrides) },
      values: { cleaned: true },
      corrective: { answerIds: ["moved"], note: " Door open " },
    });
  const sent = {
    key: "a",
    date: "2026-01-15",
    values: { cleaned: true },
    correctiveAnswerIds: ["moved"],
    correctiveNote: "Door open",
  };

  it("creates the first record, having seen none", () => {
    expect(request({})).toEqual({
      method: "POST",
      input: { ...sent, occurrenceId: "a", seenRecordedAt: null },
    });
  });

  it("updates an active record, saying which one was seen", () => {
    expect(
      request({
        recordId: "record",
        recordState: "active",
        completedAt: SEEN_AT,
      }),
    ).toEqual({
      method: "PUT",
      input: { ...sent, recordId: "record", seenRecordedAt: SEEN_AT },
    });
  });

  it("updates an undone record, having seen none", () => {
    expect(
      request({
        recordId: "record",
        recordState: "voided",
        completedAt: SEEN_AT,
      }),
    ).toEqual({
      method: "PUT",
      input: { ...sent, recordId: "record", seenRecordedAt: null },
    });
  });
});
