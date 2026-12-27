import { recordItemSchema, instantToIso } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { toCorrectivesByRecord, toRecordItem } from "./records.mapper.js";
import type { RecordRow } from "./records.repository.js";

const OCCURRENCE_ID = "11111111-1111-4111-8111-111111111111";
const SCHEDULE_ID = "22222222-2222-4222-8222-222222222222";
const TARGET_ID = "33333333-3333-4333-8333-333333333333";
const VERSION_ID = "88888888-8888-4888-8888-888888888888";
const RECORD_ID = "44444444-4444-4444-8444-444444444444";
const CREATOR_ID = "55555555-5555-4555-8555-555555555555";
const RECORDER_ID = "66666666-6666-4666-8666-666666666666";
const VOIDER_ID = "77777777-7777-4777-8777-777777777777";

const AREA_ID = "99999999-9999-4999-8999-999999999999";
const DUE_AT = Temporal.Instant.from("2026-08-23T05:00:00.000Z");

function row(overrides: Partial<RecordRow> = {}): RecordRow {
  return {
    rowId: RECORD_ID,
    occurrenceId: OCCURRENCE_ID,
    checkScheduleId: SCHEDULE_ID,
    entryDate: "2026-08-23",
    entryTime: "08:00",
    availableAt: Temporal.Instant.from("2026-08-23T00:00:00.000Z"),
    dueAt: DUE_AT,
    title: "Morning fridge check",
    checkVersionId: VERSION_ID,
    category: "temperature",
    targetId: TARGET_ID,
    targetName: "Fridge 1",
    targetKind: "equipment",
    targetAreaId: null,
    targetAreaName: null,
    resolvedLimits: { temperature: { min: 0, max: 5 } },
    roomKey: null,
    recordId: null,
    recordCreatedAt: null,
    recordedAt: null,
    voidedAt: null,
    createdById: null,
    createdByFirstName: null,
    createdByLastName: null,
    recordedById: null,
    recordedByFirstName: null,
    recordedByLastName: null,
    voidedById: null,
    voidedByFirstName: null,
    voidedByLastName: null,
    recordResult: null,
    values: null,
    ...overrides,
  };
}

const submittedRecord: Partial<RecordRow> = {
  recordId: RECORD_ID,
  recordCreatedAt: Temporal.Instant.from("2026-08-23T04:40:00.000Z"),
  recordedAt: Temporal.Instant.from("2026-08-23T04:50:00.000Z"),
  createdById: CREATOR_ID,
  createdByFirstName: "Ada",
  createdByLastName: "Admin",
  recordedById: RECORDER_ID,
  recordedByFirstName: "Emil",
  recordedByLastName: "Employee",
  recordResult: "not_evaluated",
  values: { cleaned: { type: "checkbox", value: true } },
};

const reading = (value: number, fails: boolean): Partial<RecordRow> => ({
  recordResult: fails ? "fail" : "pass",
  values: {
    temperature: {
      type: "measurement",
      value,
      unit: "celsius",
      min: 0,
      max: 5,
      fails,
    },
  },
});

describe("toRecordItem stored occurrence values", () => {
  it("returns the stored occurrence fields", () => {
    const item = toRecordItem(row());

    expect(item).toMatchObject({
      id: RECORD_ID,
      kind: "scheduled",
      occurrenceId: OCCURRENCE_ID,
      checkScheduleId: SCHEDULE_ID,
      entryDate: "2026-08-23",
      entryTime: "08:00",
      dueAt: instantToIso(DUE_AT),
      title: "Morning fridge check",
      checkVersionId: VERSION_ID,
      category: "temperature",
      targetId: TARGET_ID,
      targetName: "Fridge 1",
      resolvedLimits: { temperature: { min: 0, max: 5 } },
    });
  });

  it("returns the snapshotted room, and none for an item outside any area", () => {
    expect(toRecordItem(row()).area).toBeNull();
    expect(
      toRecordItem(
        row({
          targetName: "Walls",
          targetAreaId: AREA_ID,
          targetAreaName: "Cutting room",
        }),
      ).area,
    ).toEqual({ id: AREA_ID, name: "Cutting room" });
  });

  it("carries the room key the query gave the row", () => {
    expect(toRecordItem(row()).roomKey).toBeNull();
    expect(toRecordItem(row({ roomKey: "2026-08-23|08:00|t|a" })).roomKey).toBe(
      "2026-08-23|08:00|t|a",
    );
  });

  it("returns the item's own name and its kind, leaving the label to the reader", () => {
    expect(
      toRecordItem(
        row({
          targetName: "Walls",
          targetKind: "component",
          targetAreaId: AREA_ID,
          targetAreaName: "Cutting room",
        }),
      ),
    ).toMatchObject({ targetName: "Walls", targetKind: "component" });
    expect(
      toRecordItem(row({ targetId: null, targetName: null, targetKind: null }))
        .targetKind,
    ).toBeNull();
  });

  it("keeps an untargeted occurrence's target null", () => {
    const item = toRecordItem(
      row({
        category: "cleaning",
        targetId: null,
        targetName: null,
        resolvedLimits: {},
      }),
    );

    expect(item.targetName).toBeNull();
    expect(item.resolvedLimits).toEqual({});
  });

  it("produces a row the shared contract accepts", () => {
    expect(
      recordItemSchema.safeParse(
        toRecordItem(row({ ...submittedRecord, ...reading(3.5, false) })),
      ).success,
    ).toBe(true);
  });
});

describe("toRecordItem state derivation", () => {
  it("maps an unrecorded occurrence to missed / none / not_submitted", () => {
    expect(toRecordItem(row())).toMatchObject({
      displayState: "missed",
      recordState: "none",
      timing: "not_submitted",
      result: "not_evaluated",
      record: null,
    });
  });

  it("maps an active record to submitted, on time when recorded before due", () => {
    expect(toRecordItem(row(submittedRecord))).toMatchObject({
      displayState: "submitted",
      recordState: "submitted",
      timing: "on_time",
    });
  });

  it("marks a submission after the due instant as late", () => {
    expect(
      toRecordItem(
        row({
          ...submittedRecord,
          recordedAt: DUE_AT.add({ milliseconds: 60_000 }),
        }),
      ).timing,
    ).toBe("late");
  });

  it("maps an opened, unrecorded no-deadline occurrence to open / none / not_submitted", () => {
    expect(toRecordItem(row({ dueAt: null }))).toMatchObject({
      displayState: "open",
      recordState: "none",
      timing: "not_submitted",
      result: "not_evaluated",
      record: null,
    });
  });

  it("maps a submitted no-deadline record to no_deadline timing, not late", () => {
    expect(
      toRecordItem(
        row({
          dueAt: null,
          ...submittedRecord,
          recordedAt: Temporal.Instant.from("2026-09-01T00:00:00.000Z"),
        }),
      ).timing,
    ).toBe("no_deadline");
  });

  it("maps a voided record to voided with no timing claim", () => {
    expect(
      toRecordItem(
        row({
          ...submittedRecord,
          voidedAt: Temporal.Instant.from("2026-08-23T06:00:00.000Z"),
          voidedById: VOIDER_ID,
          voidedByFirstName: "Ada",
          voidedByLastName: "Admin",
        }),
      ),
    ).toMatchObject({
      displayState: "voided",
      recordState: "voided",
      timing: "not_submitted",
    });
  });

  it("reports the retained result even on a voided record", () => {
    expect(
      toRecordItem(
        row({
          ...submittedRecord,
          ...reading(9.1, true),
          voidedAt: Temporal.Instant.from("2026-08-23T06:00:00.000Z"),
        }),
      ),
    ).toMatchObject({ displayState: "voided", result: "fail" });
  });

  it("carries the stored result through", () => {
    expect(
      toRecordItem(row({ ...submittedRecord, ...reading(3.5, false) })).result,
    ).toBe("pass");
    expect(
      toRecordItem(row({ ...submittedRecord, ...reading(9.1, true) })).result,
    ).toBe("fail");
    expect(toRecordItem(row(submittedRecord)).result).toBe("not_evaluated");
  });
});

describe("toRecordItem record detail", () => {
  it("maps timestamps to ISO strings and carries the answers and what was done about a failure", () => {
    const corrective = {
      answers: [{ id: "a_moved", label: "Moved product" }],
      note: "Door was open",
    };
    const item = toRecordItem(
      row({ ...submittedRecord, ...reading(9.1, true) }),
      corrective,
    );

    expect(item.record).toMatchObject({
      recordId: RECORD_ID,
      createdAt: "2026-08-23T04:40:00.000Z",
      recordedAt: "2026-08-23T04:50:00.000Z",
      voidedAt: null,
      values: { temperature: { value: 9.1, fails: true } },
      corrective,
    });
  });

  it("has no corrective for a record that was given none", () => {
    expect(toRecordItem(row(submittedRecord)).record?.corrective).toBeNull();
  });

  it("keeps the creator, current recorder and void actor apart", () => {
    const item = toRecordItem(
      row({
        ...submittedRecord,
        voidedAt: Temporal.Instant.from("2026-08-23T06:00:00.000Z"),
        voidedById: VOIDER_ID,
        voidedByFirstName: "Vera",
        voidedByLastName: "Void",
      }),
    );

    expect(item.record?.createdBy).toEqual({
      id: CREATOR_ID,
      firstName: "Ada",
      lastName: "Admin",
    });
    expect(item.record?.recordedBy).toEqual({
      id: RECORDER_ID,
      firstName: "Emil",
      lastName: "Employee",
    });
    expect(item.record?.voidedBy).toEqual({
      id: VOIDER_ID,
      firstName: "Vera",
      lastName: "Void",
    });
  });

  it("leaves the void actor null while the record is active", () => {
    expect(toRecordItem(row(submittedRecord)).record?.voidedBy).toBeNull();
  });

  it("exposes no field M0 does not store", () => {
    const detail = toRecordItem(row(submittedRecord)).record!;

    expect(Object.keys(detail).sort()).toEqual([
      "corrective",
      "createdAt",
      "createdBy",
      "recordId",
      "recordedAt",
      "recordedBy",
      "values",
      "voidedAt",
      "voidedBy",
    ]);
  });
});

describe("toRecordItem on-demand entries", () => {
  it("marks a record without an occurrence as on-demand with no deadline", () => {
    const item = toRecordItem(
      row({
        ...submittedRecord,
        occurrenceId: null,
        availableAt: null,
        dueAt: null,
      }),
    );

    expect(item).toMatchObject({
      id: RECORD_ID,
      kind: "on_demand",
      occurrenceId: null,
      availableAt: null,
      dueAt: null,
      displayState: "submitted",
      timing: "no_deadline",
    });
  });
});

describe("toCorrectivesByRecord", () => {
  const OTHER_RECORD = "44444444-4444-4444-8444-444444444445";

  it("gathers each record's answers in the order they arrive, with its note", () => {
    const byRecord = toCorrectivesByRecord([
      {
        checkRecordId: RECORD_ID,
        note: "Door was open",
        answerId: "a_moved",
        label: "Moved product",
      },
      {
        checkRecordId: RECORD_ID,
        note: "Door was open",
        answerId: "a_manager",
        label: "Notified manager",
      },
      { checkRecordId: OTHER_RECORD, note: null, answerId: null, label: null },
    ]);

    expect(byRecord.get(RECORD_ID)).toEqual({
      answers: [
        { id: "a_moved", label: "Moved product" },
        { id: "a_manager", label: "Notified manager" },
      ],
      note: "Door was open",
    });
    expect(byRecord.get(OTHER_RECORD)).toEqual({ answers: [], note: null });
  });
});
