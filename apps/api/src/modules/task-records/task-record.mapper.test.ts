import { describe, expect, it } from "vitest";
import type { FormDefinition } from "@haccp/shared";
import type { TaskRecord } from "../../core/db/schema/task-records.js";
import { toReadingRows, toTaskRecordResponse } from "./task-record.mapper.js";

const RECORD_ID = "00000000-0000-4000-8000-000000000001";
const OCCURRENCE_ID = "00000000-0000-4000-8000-000000000002";
const USER_ID = "00000000-0000-4000-8000-000000000003";
const OTHER_USER_ID = "00000000-0000-4000-8000-000000000004";
const VERSION_ID = "00000000-0000-4000-8000-000000000005";
const LOCATION_ID = "00000000-0000-4000-8000-000000000006";
const TARGET_ID = "00000000-0000-4000-8000-000000000007";
const TEMPLATE_ID = "00000000-0000-4000-8000-000000000008";
const ORGANIZATION_ID = "00000000-0000-4000-8000-000000000009";

function makeRecord(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    id: RECORD_ID,
    locationId: LOCATION_ID,
    organizationId: ORGANIZATION_ID,
    taskTemplateId: TEMPLATE_ID,
    occurrenceId: OCCURRENCE_ID,
    title: "Wipe counters",
    formVersionId: VERSION_ID,
    targetId: null,
    targetName: null,
    targetAreaId: null,
    targetAreaName: null,
    resolvedLimits: {},
    entryDate: "2026-08-19",
    entryTime: "08:00",
    values: { cleaned: { type: "checkbox", value: true } },
    result: "not_evaluated",
    createdAt: new Date("2026-08-19T08:00:00Z"),
    createdByUserId: USER_ID,
    recordedAt: new Date("2026-08-19T08:00:00Z"),
    recordedByUserId: USER_ID,
    voidedAt: null,
    voidedByUserId: null,
    ...overrides,
  };
}

describe("toTaskRecordResponse", () => {
  it("maps an active record with its answers and result", () => {
    expect(toTaskRecordResponse(makeRecord())).toEqual({
      id: RECORD_ID,
      kind: "scheduled",
      occurrenceId: OCCURRENCE_ID,
      taskTemplateId: TEMPLATE_ID,
      formVersionId: VERSION_ID,
      entryDate: "2026-08-19",
      entryTime: "08:00",
      active: true,
      createdAt: "2026-08-19T08:00:00.000Z",
      createdByUserId: USER_ID,
      recordedAt: "2026-08-19T08:00:00.000Z",
      recordedByUserId: USER_ID,
      voidedAt: null,
      voidedByUserId: null,
      result: "not_evaluated",
      values: { cleaned: { type: "checkbox", value: true } },
      corrective: null,
    });
  });

  it("marks a record without an occurrence as on-demand", () => {
    expect(toTaskRecordResponse(makeRecord({ occurrenceId: null })).kind).toBe(
      "on_demand",
    );
  });

  it("marks a voided record inactive and reports void attribution", () => {
    const response = toTaskRecordResponse(
      makeRecord({
        voidedAt: new Date("2026-08-19T09:00:00Z"),
        voidedByUserId: OTHER_USER_ID,
      }),
    );

    expect(response.active).toBe(false);
    expect(response.voidedAt).toBe("2026-08-19T09:00:00.000Z");
    expect(response.voidedByUserId).toBe(OTHER_USER_ID);
  });

  it("does not expose a separate last-edited attribution — current recordedAt/recordedByUserId is the only value shown", () => {
    const response = toTaskRecordResponse(
      makeRecord({
        recordedAt: new Date("2026-08-19T10:00:00Z"),
        recordedByUserId: OTHER_USER_ID,
      }),
    );

    expect(response).not.toHaveProperty("lastEditedAt");
    expect(response).not.toHaveProperty("lastEditedByUserId");
    expect(response).not.toHaveProperty("organizationId");
    expect(response).not.toHaveProperty("locationId");
    expect(response).not.toHaveProperty("voidReason");
    expect(response.recordedAt).toBe("2026-08-19T10:00:00.000Z");
    expect(response.recordedByUserId).toBe(OTHER_USER_ID);
  });
});

describe("toReadingRows", () => {
  const recordedAt = new Date("2026-08-19T08:00:00Z");
  const measurement = (id: string, parameter: "temperature" | "ph") => ({
    id,
    label: id,
    required: false,
    type: "measurement" as const,
    parameter,
    unit: parameter === "ph" ? ("ph" as const) : ("celsius" as const),
    limits: { min: null, max: null },
  });
  // Field ids are free text: only the definition says what a field measures.
  const definition: FormDefinition = {
    fields: [
      measurement("core", "temperature"),
      measurement("acidity", "ph"),
      {
        id: "note",
        label: "Note",
        required: false,
        type: "text",
        multiline: false,
      },
    ],
    correctiveAction: "optional",
  };

  it("writes one typed row per answered measurement, with the limits it was judged against", () => {
    const rows = toReadingRows({
      recordId: RECORD_ID,
      locationId: LOCATION_ID,
      targetId: TARGET_ID,
      recordedAt,
      definition,
      values: {
        core: {
          type: "measurement",
          value: 7.5,
          unit: "celsius",
          min: 0,
          max: 5,
          fails: true,
        },
        acidity: {
          type: "measurement",
          value: 4.2,
          unit: "ph",
          min: null,
          max: 4.6,
          fails: false,
        },
        note: { type: "text", value: "Door left open" },
      },
    });

    expect(rows).toEqual([
      {
        taskRecordId: RECORD_ID,
        fieldId: "core",
        locationId: LOCATION_ID,
        targetId: TARGET_ID,
        parameter: "temperature",
        value: "7.5",
        minValue: "0",
        maxValue: "5",
        fails: true,
        recordedAt,
      },
      {
        taskRecordId: RECORD_ID,
        fieldId: "acidity",
        locationId: LOCATION_ID,
        targetId: TARGET_ID,
        parameter: "ph",
        value: "4.2",
        minValue: null,
        maxValue: "4.6",
        fails: false,
        recordedAt,
      },
    ]);
  });

  it("skips an empty optional measurement", () => {
    expect(
      toReadingRows({
        recordId: RECORD_ID,
        locationId: LOCATION_ID,
        targetId: null,
        recordedAt,
        definition,
        values: {
          core: {
            type: "measurement",
            value: null,
            unit: "celsius",
            min: 0,
            max: 5,
            fails: false,
          },
        },
      }),
    ).toEqual([]);
  });
});
