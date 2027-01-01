import type {
  CheckRecordResponse,
  FormDefinition,
  TodayResponse,
  TodayCheckItem,
} from "@haccp/shared";
import { instantToIso } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  applyOptimisticRecord,
  applyOptimisticVoid,
  applyServerRecord,
  restoreItem,
} from "./optimistic";
import type { RecordMutationInput } from "./optimistic";

const DATE = "2026-01-15";
const USER = "00000000-0000-4000-8000-00000000user";
const TEMPLATE_A = "00000000-0000-4000-8000-00000000000a";
const OCCURRENCE_A = "00000000-0000-4000-8000-0000000occa";
const OCCURRENCE_B = "00000000-0000-4000-8000-0000000occb";
const NOW = Temporal.Instant.from("2026-01-15T10:00:00.000Z");
const CLEANING_VERSION = "00000000-0000-4000-8000-0000000000c1";
const FRIDGE_VERSION = "00000000-0000-4000-8000-0000000000c2";

const CLEANING: FormDefinition = {
  correctiveAction: "optional",
  fields: [
    { id: "cleaned", type: "checkbox", label: "Cleaned", required: true },
  ],
};

const FRIDGE_CHECK: FormDefinition = {
  correctiveAction: "required_on_fail",
  fields: [
    {
      id: "temperature",
      type: "measurement",
      label: "Temperature",
      required: true,
      parameter: "temperature",
      unit: "celsius",
      limits: { min: 0, max: 8 },
    },
  ],
};

function summary(id: string, definition: FormDefinition) {
  return {
    id,
    checkId: "00000000-0000-4000-8000-0000000000f0",
    checkName: "Form",
    category: "hygiene" as const,
    appliesTo: "per_item" as const,
    onDemand: false,
    version: 1,
    publishedAt: "2026-01-01T00:00:00.000Z",
    definition,
  };
}

function checkItem(overrides: Partial<TodayCheckItem> = {}): TodayCheckItem {
  return {
    kind: "scheduled",
    occurrenceId: OCCURRENCE_A,
    recordId: null,
    checkScheduleId: TEMPLATE_A,
    title: "Check",
    checkVersionId: CLEANING_VERSION,
    targetId: null,
    targetName: null,
    targetKind: null,
    area: null,
    resolvedLimits: {},
    scheduledTime: "07:00",
    timeSlot: "morning",
    date: DATE,
    availableAt: "2026-01-15T00:00:00.000Z",
    dueAt: "2026-01-15T07:00:00.000Z",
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

function response(checkItems: {
  morning?: TodayCheckItem[];
  afternoon?: TodayCheckItem[];
  evening?: TodayCheckItem[];
  entries?: TodayCheckItem[];
}): TodayResponse {
  return {
    date: DATE,
    locationId: "00000000-0000-4000-8000-0000000000loc",
    currentUserId: USER,
    checkVersions: {
      [CLEANING_VERSION]: summary(CLEANING_VERSION, CLEANING),
      [FRIDGE_VERSION]: summary(FRIDGE_VERSION, FRIDGE_CHECK),
    },
    sections: {
      morning: checkItems.morning ?? [],
      afternoon: checkItems.afternoon ?? [],
      evening: checkItems.evening ?? [],
    },
    onDemand: { checks: [], items: [], entries: checkItems.entries ?? [] },
  };
}

function ordinaryInput(key: string): RecordMutationInput {
  return { key, values: { cleaned: true } };
}

describe("applyOptimisticRecord — completion", () => {
  it("marks the matching occurrence active and completed by the current user", () => {
    const before = response({ morning: [checkItem()] });
    const after = applyOptimisticRecord(
      before,
      ordinaryInput(OCCURRENCE_A),
      USER,
      NOW,
    );

    expect(after?.sections.morning[0]).toMatchObject({
      recordState: "active",
      status: "completed",
      completedAt: instantToIso(NOW),
      completedBy: { id: USER, firstName: "", lastName: "" },
      result: "not_evaluated",
      values: { cleaned: { type: "checkbox", value: true } },
    });
  });

  it("matches on occurrenceId only — same template/time rows cannot cross-patch", () => {
    const before = response({
      morning: [
        checkItem({ occurrenceId: OCCURRENCE_A, scheduledTime: "07:00" }),
        checkItem({ occurrenceId: OCCURRENCE_B, scheduledTime: "07:00" }),
      ],
    });
    const after = applyOptimisticRecord(
      before,
      ordinaryInput(OCCURRENCE_A),
      USER,
      NOW,
    );

    expect(after?.sections.morning[0].recordState).toBe("active");
    expect(after?.sections.morning[1].recordState).toBe("none");
  });

  it("patches across whichever section holds the occurrence", () => {
    const before = response({
      evening: [checkItem({ scheduledTime: "18:00", timeSlot: "evening" })],
    });
    const after = applyOptimisticRecord(
      before,
      ordinaryInput(OCCURRENCE_A),
      USER,
      NOW,
    );

    expect(after?.sections.evening[0].status).toBe("completed");
  });

  it("returns the identical reference when nothing matched", () => {
    const before = response({ morning: [checkItem()] });
    const after = applyOptimisticRecord(
      before,
      ordinaryInput(OCCURRENCE_B),
      USER,
      NOW,
    );

    // Same reference, so React Query does not notify subscribers for a no-op.
    expect(after).toBe(before);
  });

  it("leaves untouched rows referentially stable", () => {
    const other = checkItem({
      occurrenceId: OCCURRENCE_B,
      scheduledTime: "09:00",
    });
    const before = response({ morning: [checkItem(), other] });
    const after = applyOptimisticRecord(
      before,
      ordinaryInput(OCCURRENCE_A),
      USER,
      NOW,
    );

    expect(after?.sections.morning[1]).toBe(other);
  });

  it("passes undefined through", () => {
    expect(
      applyOptimisticRecord(undefined, ordinaryInput(OCCURRENCE_A), USER, NOW),
    ).toBeUndefined();
  });

  it("does not mutate the previous response", () => {
    const before = response({ morning: [checkItem()] });
    applyOptimisticRecord(before, ordinaryInput(OCCURRENCE_A), USER, NOW);

    // Rollback depends on the captured previous value staying pristine.
    expect(before.sections.morning[0].status).toBe("pending");
    expect(before.sections.morning[0].completedAt).toBeNull();
  });
});

describe("applyOptimisticVoid", () => {
  const completed = checkItem({
    recordState: "active",
    status: "completed",
    completedAt: "2026-01-15T05:10:00.000Z",
    completedBy: { id: USER, firstName: "Ann", lastName: "Lee" },
    result: "not_evaluated",
    values: { cleaned: { type: "checkbox", value: true } },
  });

  it("clears completion metadata and the answers, and marks recordState voided", () => {
    const before = response({ morning: [completed] });
    const after = applyOptimisticVoid(before, OCCURRENCE_A, NOW);

    expect(after?.sections.morning[0]).toMatchObject({
      recordState: "voided",
      completedAt: null,
      completedBy: null,
      result: null,
      values: null,
      corrective: null,
    });
  });

  it("recomputes status as overdue once dueAt has passed", () => {
    const before = response({
      morning: [completed],
    });
    const after = applyOptimisticVoid(before, OCCURRENCE_A, NOW);

    // dueAt is 07:00Z on the base fixture; NOW is 10:00Z.
    expect(after?.sections.morning[0].status).toBe("overdue");
  });

  it("recomputes status as pending when dueAt is still ahead", () => {
    const evening = checkItem({
      scheduledTime: "18:00",
      timeSlot: "evening",
      dueAt: "2026-01-15T18:00:00.000Z",
      recordState: "active",
      status: "completed",
      completedAt: "2026-01-15T05:10:00.000Z",
    });
    const before = response({ evening: [evening] });
    const after = applyOptimisticVoid(before, OCCURRENCE_A, NOW);

    expect(after?.sections.evening[0].status).toBe("pending");
  });

  it("returns the identical reference when nothing matched", () => {
    const before = response({ morning: [completed] });
    expect(applyOptimisticVoid(before, OCCURRENCE_B, NOW)).toBe(before);
  });

  it("recomputes status as pending, never overdue, for a no-deadline occurrence", () => {
    const noDeadline = checkItem({
      dueAt: null,
      recordState: "active",
      status: "completed",
      completedAt: "2026-01-15T05:10:00.000Z",
    });
    const before = response({ morning: [noDeadline] });
    const after = applyOptimisticVoid(
      before,
      OCCURRENCE_A,
      Temporal.Instant.from("2026-03-01T00:00:00.000Z"),
    );

    expect(after?.sections.morning[0].status).toBe("pending");
    expect(after?.sections.morning[0].dueAt).toBeNull();
  });
});

describe("applyOptimisticRecord — judged answers", () => {
  const fridge = checkItem({
    checkVersionId: FRIDGE_VERSION,
    targetId: "00000000-0000-4000-8000-0000000000eq",
    targetName: "Fridge 1",
    // The occurrence's own limits, narrower than the form's 0–8 default.
    resolvedLimits: { temperature: { min: 0, max: 5 } },
  });

  function reading(
    temperature: number,
    correctiveNote?: string,
  ): RecordMutationInput {
    return {
      key: OCCURRENCE_A,
      values: { temperature },
      ...(correctiveNote === undefined ? {} : { correctiveNote }),
    };
  }

  it("passes an in-range reading against the occurrence's limits", () => {
    const before = response({ morning: [fridge] });
    const after = applyOptimisticRecord(before, reading(3.2), USER, NOW);

    expect(after?.sections.morning[0]).toMatchObject({
      result: "pass",
      values: {
        temperature: {
          type: "measurement",
          value: 3.2,
          unit: "celsius",
          min: 0,
          max: 5,
          fails: false,
        },
      },
      corrective: null,
      status: "completed",
      recordState: "active",
    });
  });

  it("fails a reading inside the form default but outside the occurrence's override", () => {
    const before = response({ morning: [fridge] });
    const after = applyOptimisticRecord(
      before,
      reading(6, "  Moved stock  "),
      USER,
      NOW,
    );

    expect(after?.sections.morning[0]).toMatchObject({
      result: "fail",
      corrective: { answers: [], note: "Moved stock" },
    });
  });

  it("drops a corrective action supplied with a passing record", () => {
    const before = response({ morning: [fridge] });
    const after = applyOptimisticRecord(
      before,
      reading(3, "not needed"),
      USER,
      NOW,
    );

    expect(after?.sections.morning[0]?.corrective).toBeNull();
  });

  it("treats the limits as inclusive", () => {
    const before = response({ morning: [fridge] });
    for (const temperature of [0, 5]) {
      const after = applyOptimisticRecord(
        before,
        reading(temperature),
        USER,
        NOW,
      );
      expect(after?.sections.morning[0]?.result).toBe("pass");
    }
  });

  it("completes without guessing a result when the answers would be rejected", () => {
    const before = response({ morning: [fridge] });
    const after = applyOptimisticRecord(
      before,
      { key: OCCURRENCE_A, values: { temperature: "warm" } },
      USER,
      NOW,
    );

    // Better a missing result for a moment than a wrong pass/fail on a HACCP log.
    expect(after?.sections.morning[0]).toMatchObject({
      status: "completed",
      result: null,
      values: null,
    });
  });

  it("completes without guessing when the check version is unknown", () => {
    const orphan = checkItem({
      checkVersionId: "00000000-0000-4000-8000-0000000000ff",
    });
    const before = response({ morning: [orphan] });
    const after = applyOptimisticRecord(
      before,
      ordinaryInput(OCCURRENCE_A),
      USER,
      NOW,
    );

    expect(after?.sections.morning[0]).toMatchObject({
      status: "completed",
      result: null,
    });
  });
});

describe("on-demand entries", () => {
  const RECORD_ID = "00000000-0000-4000-8000-0000000rec1";
  const entry = checkItem({
    kind: "on_demand",
    occurrenceId: null,
    recordId: RECORD_ID,
    recordState: "active",
    status: "completed",
    completedAt: "2026-01-15T09:00:00.000Z",
    completedBy: { id: USER, firstName: "Ann", lastName: "Lee" },
    result: "not_evaluated",
    values: { cleaned: { type: "checkbox", value: true } },
  });

  it("patches an edited entry by its record id", () => {
    const before = response({ entries: [entry] });
    const after = applyOptimisticRecord(
      before,
      ordinaryInput(RECORD_ID),
      USER,
      NOW,
    );

    expect(after?.onDemand.entries[0]).toMatchObject({
      completedAt: instantToIso(NOW),
      completedBy: { id: USER },
    });
  });

  it("removes an undone entry instead of leaving it waiting", () => {
    const before = response({ morning: [checkItem()], entries: [entry] });
    const after = applyOptimisticVoid(before, RECORD_ID, NOW);

    expect(after?.onDemand.entries).toEqual([]);
    expect(after?.sections.morning[0]).toBe(before.sections.morning[0]);
  });
});

describe("applyServerRecord", () => {
  const saved: CheckRecordResponse = {
    id: "00000000-0000-4000-8000-0000000rec1",
    kind: "scheduled",
    occurrenceId: OCCURRENCE_A,
    checkScheduleId: TEMPLATE_A,
    checkVersionId: CLEANING_VERSION,
    entryDate: DATE,
    entryTime: "07:00",
    active: true,
    createdAt: "2026-01-15T09:58:00.000Z",
    createdByUserId: USER,
    recordedAt: "2026-01-15T09:59:00.000Z",
    recordedByUserId: USER,
    voidedAt: null,
    voidedByUserId: null,
    result: "fail",
    values: { cleaned: { type: "checkbox", value: true } },
    corrective: { answers: [], note: "Cleaned again" },
  };

  it("replaces the device's guess with what the server saved", () => {
    const marked = applyOptimisticRecord(
      response({ morning: [checkItem()] }),
      ordinaryInput(OCCURRENCE_A),
      USER,
      NOW,
    );
    const after = applyServerRecord(marked, OCCURRENCE_A, saved);

    expect(after?.sections.morning[0]).toEqual({
      ...marked?.sections.morning[0],
      recordId: saved.id,
      completedAt: saved.recordedAt,
      result: saved.result,
      values: saved.values,
      corrective: saved.corrective,
    });
  });

  it("leaves an undone check without a completion time", () => {
    const undone = applyOptimisticVoid(
      response({ morning: [checkItem({ recordState: "active" })] }),
      OCCURRENCE_A,
      NOW,
    );

    expect(
      applyServerRecord(undone, OCCURRENCE_A, { ...saved, active: false }),
    ).toBe(undone);
  });
});

describe("restoreItem", () => {
  it("puts back one item and keeps the marks of the others", () => {
    const before = response({
      morning: [checkItem(), checkItem({ occurrenceId: OCCURRENCE_B })],
    });
    const marked = [OCCURRENCE_A, OCCURRENCE_B].reduce<
      TodayResponse | undefined
    >(
      (day, key) => applyOptimisticRecord(day, ordinaryInput(key), USER, NOW),
      before,
    );
    const after = restoreItem(marked, OCCURRENCE_A, before);

    expect(after?.sections.morning[0]).toBe(before.sections.morning[0]);
    expect(after?.sections.morning[1]).toBe(marked?.sections.morning[1]);
  });

  it("changes nothing when the item wasn't there before", () => {
    const now = response({ morning: [checkItem()] });

    expect(restoreItem(now, OCCURRENCE_A, undefined)).toBe(now);
    expect(restoreItem(now, OCCURRENCE_A, response({}))).toBe(now);
  });
});
