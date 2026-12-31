import { API_ERROR_CODE, type FormDefinition } from "@haccp/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../../core/errors/app-errors.js";

const checkRecordRepository = vi.hoisted(() => ({
  findOccurrenceForRecording: vi.fn(),
  findRecordForWrite: vi.fn(),
  insertRecord: vi.fn(),
  updateRecordAnswers: vi.fn(),
  replaceReadings: vi.fn(),
  replaceDeviation: vi.fn(),
  voidActiveRecord: vi.fn(),
}));

const checkRepository = vi.hoisted(() => ({
  findActiveWithLatestVersion: vi.fn(),
}));

const targetRepository = vi.hoisted(() => ({
  findActiveItem: vi.fn(),
}));

vi.mock("./check-record.repository.js", () => ({ checkRecordRepository }));
vi.mock("../checks/check.repository.js", () => ({ checkRepository }));
vi.mock("../targets/target.repository.js", () => ({ targetRepository }));

const { checkRecordService } = await import("./check-record.service.js");

const LOCATION_ID = "00000000-0000-4000-8000-0000000000a1";
const OCCURRENCE_ID = "00000000-0000-4000-8000-0000000000b1";
const RECORD_ID = "00000000-0000-4000-8000-0000000000c1";
const USER_ID = "00000000-0000-4000-8000-0000000000d1";
const VERSION_ID = "00000000-0000-4000-8000-0000000000e1";
const TARGET_ID = "00000000-0000-4000-8000-0000000000f1";
const SCHEDULE_ID = "00000000-0000-4000-8000-0000000000a2";
const AREA_ID = "00000000-0000-4000-8000-0000000000a3";
const ORG_ID = "00000000-0000-4000-8000-0000000000a4";
const TZ = "Europe/Sofia";
// 15:00 in Sofia (UTC+3).
const NOW = Temporal.Instant.from("2026-08-19T12:00:00Z");

const SCOPE = {
  organizationId: ORG_ID,
  locationId: LOCATION_ID,
  occurrenceId: OCCURRENCE_ID,
  actorUserId: USER_ID,
};

const WRITE_SCOPE = {
  organizationId: ORG_ID,
  locationId: LOCATION_ID,
  recordId: RECORD_ID,
  actorUserId: USER_ID,
};

const FRIDGE: FormDefinition = {
  fields: [
    {
      id: "temperature",
      type: "measurement",
      label: "Temperature",
      required: true,
      parameter: "temperature",
      unit: "celsius",
      limits: { min: 0, max: 5 },
    },
  ],
  correctiveAction: "required_on_fail",
};

const CLEANING: FormDefinition = {
  fields: [
    { id: "cleaned", type: "checkbox", label: "Cleaned", required: true },
  ],
  correctiveAction: "required_on_fail",
};

function makeOccurrence(overrides: Record<string, unknown> = {}) {
  return {
    id: OCCURRENCE_ID,
    locationId: LOCATION_ID,
    checkScheduleId: SCHEDULE_ID,
    title: "Fridge check",
    targetId: TARGET_ID,
    targetName: "Fish fridge",
    occurrenceDate: "2026-08-19",
    scheduledTime: "08:00",
    availableAt: Temporal.Instant.from("2026-08-19T00:00:00Z"),
    checkVersionId: VERSION_ID,
    definition: FRIDGE,
    resolvedLimits: { temperature: { min: 0, max: 5 } },
    ...overrides,
  };
}

function makeRecordRow(overrides: Record<string, unknown> = {}) {
  return {
    id: RECORD_ID,
    locationId: LOCATION_ID,
    checkScheduleId: SCHEDULE_ID,
    occurrenceId: OCCURRENCE_ID,
    title: "Fridge check",
    checkVersionId: VERSION_ID,
    targetId: TARGET_ID,
    targetName: "Fish fridge",
    resolvedLimits: { temperature: { min: 0, max: 5 } },
    entryDate: "2026-08-19",
    entryTime: "08:00",
    values: {},
    result: "pass",
    createdAt: NOW,
    createdByUserId: USER_ID,
    recordedAt: NOW,
    recordedByUserId: USER_ID,
    voidedAt: null,
    voidedByUserId: null,
    ...overrides,
  };
}

/** The insert/update echo what the service wrote, as the database would. */
function echoWrites() {
  checkRecordRepository.insertRecord.mockImplementation(
    (_tx: unknown, values: Record<string, unknown>) =>
      Promise.resolve(makeRecordRow(values)),
  );
  checkRecordRepository.updateRecordAnswers.mockImplementation(
    (
      _tx: unknown,
      _target: unknown,
      _seen: unknown,
      values: Record<string, unknown>,
    ) => Promise.resolve(makeRecordRow(values)),
  );
}

// An object, as the after-commit tasks are kept against it.
const TX = { name: "tx" };

function fakeDb() {
  return {
    transaction: (fn: (tx: unknown) => unknown) => fn(TX),
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  echoWrites();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("create", () => {
  it("404s when the occurrence is not found within the location scope", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(null);

    await expect(
      checkRecordService.create(fakeDb(), SCOPE, {
        values: { temperature: 3 },
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rejects a write before the occurrence's availableAt", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence({
        availableAt: Temporal.Instant.from("2026-08-19T12:00:00.001Z"),
      }),
    );

    await expect(
      checkRecordService.create(fakeDb(), SCOPE, {
        values: { temperature: 3 },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("accepts a write at exactly availableAt", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence({ availableAt: NOW }),
    );

    await expect(
      checkRecordService.create(fakeDb(), SCOPE, {
        values: { temperature: 3 },
      }),
    ).resolves.toMatchObject({ id: RECORD_ID });
  });

  it("stores a passing reading against the occurrence's own check version", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence(),
    );

    const result = await checkRecordService.create(fakeDb(), SCOPE, {
      values: { temperature: 3 },
      correctiveNote: "ignored on a pass",
    });

    expect(checkRecordRepository.insertRecord).toHaveBeenCalledWith(
      TX,
      expect.objectContaining({
        occurrenceId: OCCURRENCE_ID,
        checkVersionId: VERSION_ID,
        result: "pass",
        createdByUserId: USER_ID,
        recordedByUserId: USER_ID,
        recordedAt: NOW,
      }),
    );
    expect(result.values.temperature).toEqual({
      type: "measurement",
      value: 3,
      unit: "celsius",
      min: 0,
      max: 5,
      fails: false,
    });
    expect(result.corrective).toBeNull();
    expect(
      checkRecordRepository.insertRecord.mock.calls[0][1],
    ).not.toHaveProperty("correctiveAction");
  });

  it("writes the reading row for the occurrence's target and location", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence(),
    );

    await checkRecordService.create(fakeDb(), SCOPE, {
      values: { temperature: 3 },
    });

    expect(checkRecordRepository.replaceReadings).toHaveBeenCalledWith(
      TX,
      RECORD_ID,
      [
        expect.objectContaining({
          checkRecordId: RECORD_ID,
          fieldId: "temperature",
          locationId: LOCATION_ID,
          targetId: TARGET_ID,
          value: "3",
          fails: false,
        }),
      ],
    );
  });

  it("judges against the occurrence's resolved limits, not the check's defaults", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence({ resolvedLimits: { temperature: { min: 0, max: 2 } } }),
    );

    const result = await checkRecordService.create(fakeDb(), SCOPE, {
      values: { temperature: 3 },
      correctiveNote: "Moved fish to the walk-in",
    });

    expect(result.result).toBe("fail");
    expect(result.corrective).toEqual({
      answers: [],
      note: "Moved fish to the walk-in",
    });
  });

  it("requires a corrective action for a failing check", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence(),
    );

    await expect(
      checkRecordService.create(fakeDb(), SCOPE, {
        values: { temperature: 12 },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(checkRecordRepository.insertRecord).not.toHaveBeenCalled();
  });

  it("does not require one when the check makes it optional", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence({
        definition: { ...FRIDGE, correctiveAction: "optional" },
      }),
    );

    await expect(
      checkRecordService.create(fakeDb(), SCOPE, {
        values: { temperature: 12 },
      }),
    ).resolves.toMatchObject({
      result: "fail",
      corrective: { answers: [], note: null },
    });
  });

  it("saves a failed check without one when the check turns it off", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence({ definition: { ...FRIDGE, correctiveAction: "off" } }),
    );

    await expect(
      checkRecordService.create(fakeDb(), SCOPE, {
        values: { temperature: 12 },
      }),
    ).resolves.toMatchObject({
      result: "fail",
      corrective: { answers: [], note: null },
    });
  });

  it("refuses a corrective action on a check that turns it off, before writing", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence({ definition: { ...FRIDGE, correctiveAction: "off" } }),
    );

    await expect(
      checkRecordService.create(fakeDb(), SCOPE, {
        values: { temperature: 12 },
        correctiveNote: "Moved stock",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(checkRecordRepository.insertRecord).not.toHaveBeenCalled();
  });

  it("rejects answers that do not fit the check version, before writing", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence({
        definition: CLEANING,
        resolvedLimits: {},
        targetId: null,
      }),
    );

    await expect(
      checkRecordService.create(fakeDb(), SCOPE, {
        values: { temperature: 3 },
      }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(checkRecordRepository.insertRecord).not.toHaveBeenCalled();
  });

  it("writes no readings for a check without measurements", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence({
        definition: CLEANING,
        resolvedLimits: {},
        targetId: null,
      }),
    );

    const result = await checkRecordService.create(fakeDb(), SCOPE, {
      values: { cleaned: true },
    });

    expect(result.result).toBe("not_evaluated");
    expect(checkRecordRepository.replaceReadings).toHaveBeenCalledWith(
      TX,
      RECORD_ID,
      [],
    );
  });

  it("copies the occurrence's room onto the record", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence({ targetAreaId: AREA_ID, targetAreaName: "Cold store" }),
    );

    await checkRecordService.create(fakeDb(), SCOPE, {
      values: { temperature: 3 },
    });

    expect(checkRecordRepository.insertRecord).toHaveBeenCalledWith(
      TX,
      expect.objectContaining({
        targetAreaId: AREA_ID,
        targetAreaName: "Cold store",
      }),
    );
  });

  it("copies the occurrence's context onto the record", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence(),
    );

    await checkRecordService.create(fakeDb(), SCOPE, {
      values: { temperature: 3 },
    });

    expect(checkRecordRepository.insertRecord).toHaveBeenCalledWith(
      TX,
      expect.objectContaining({
        locationId: LOCATION_ID,
        checkScheduleId: SCHEDULE_ID,
        occurrenceId: OCCURRENCE_ID,
        title: "Fridge check",
        targetId: TARGET_ID,
        targetName: "Fish fridge",
        resolvedLimits: { temperature: { min: 0, max: 5 } },
        entryDate: "2026-08-19",
        entryTime: "08:00",
      }),
    );
  });

  it("maps a duplicate record to CHECK_RECORD_ALREADY_EXISTS", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence(),
    );
    checkRecordRepository.insertRecord.mockResolvedValue(null);
    checkRecordRepository.updateRecordAnswers.mockResolvedValue(null);

    const error = await checkRecordService
      .create(fakeDb(), SCOPE, { values: { temperature: 3 } })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({
      code: API_ERROR_CODE.CHECK_RECORD_ALREADY_EXISTS,
    });
    expect(checkRecordRepository.replaceReadings).not.toHaveBeenCalled();
    expect(checkRecordRepository.replaceDeviation).not.toHaveBeenCalled();
  });
});

describe("deviations", () => {
  const WITH_ANSWERS: FormDefinition = {
    ...FRIDGE,
    corrective: {
      answers: [
        { id: "a_moved", label: "Moved product" },
        { id: "a_manager", label: "Notified manager" },
      ],
      multiple: true,
      allowNote: true,
    },
  };

  function occurrenceWith(corrective: Partial<FormDefinition["corrective"]>) {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence({
        definition: {
          ...WITH_ANSWERS,
          corrective: { ...WITH_ANSWERS.corrective, ...corrective },
        },
      }),
    );
  }

  it("saves a failed record's deviation with its answers, in the check's order", async () => {
    occurrenceWith({});

    const result = await checkRecordService.create(fakeDb(), SCOPE, {
      values: { temperature: 12 },
      correctiveAnswerIds: ["a_manager", "a_moved"],
      correctiveNote: " Door was open ",
    });

    expect(result.corrective).toEqual({
      answers: [
        { id: "a_moved", label: "Moved product" },
        { id: "a_manager", label: "Notified manager" },
      ],
      note: "Door was open",
    });
    expect(checkRecordRepository.replaceDeviation).toHaveBeenCalledWith(
      TX,
      RECORD_ID,
      {
        row: { checkRecordId: RECORD_ID, note: "Door was open" },
        answers: [
          { answerId: "a_moved", label: "Moved product", position: 0 },
          { answerId: "a_manager", label: "Notified manager", position: 1 },
        ],
      },
    );
  });

  it("clears the deviation when the record passes", async () => {
    occurrenceWith({});

    await checkRecordService.create(fakeDb(), SCOPE, {
      values: { temperature: 3 },
      correctiveAnswerIds: ["a_moved"],
    });

    expect(checkRecordRepository.replaceDeviation).toHaveBeenCalledWith(
      TX,
      RECORD_ID,
      null,
    );
  });

  it("keeps a deviation for a failed record with nothing recorded about it", async () => {
    checkRecordRepository.findOccurrenceForRecording.mockResolvedValue(
      makeOccurrence({
        definition: { ...FRIDGE, correctiveAction: "optional" },
      }),
    );

    await checkRecordService.create(fakeDb(), SCOPE, {
      values: { temperature: 12 },
    });

    expect(checkRecordRepository.replaceDeviation).toHaveBeenCalledWith(
      TX,
      RECORD_ID,
      expect.objectContaining({
        row: expect.objectContaining({ note: null }),
        answers: [],
      }),
    );
  });

  it.each([
    [
      "an answer the check does not have",
      {},
      { correctiveAnswerIds: ["a_other"] },
    ],
    [
      "several answers when the check takes one",
      { multiple: false },
      { correctiveAnswerIds: ["a_moved", "a_manager"] },
    ],
    [
      "a note when the check takes none",
      { allowNote: false },
      { correctiveAnswerIds: ["a_moved"], correctiveNote: "Door was open" },
    ],
    ["nothing when an answer is required", {}, {}],
  ])("rejects %s", async (_name, corrective, input) => {
    occurrenceWith(corrective);

    await expect(
      checkRecordService.create(fakeDb(), SCOPE, {
        values: { temperature: 12 },
        ...input,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(checkRecordRepository.insertRecord).not.toHaveBeenCalled();
  });

  it("rewrites the deviation when a record is edited", async () => {
    checkRecordRepository.findRecordForWrite.mockResolvedValue({
      record: makeRecordRow(),
      definition: WITH_ANSWERS,
      availableAt: Temporal.Instant.from("2026-08-19T00:00:00Z"),
    });

    await checkRecordService.update(fakeDb(), WRITE_SCOPE, {
      values: { temperature: 9 },
      correctiveAnswerIds: ["a_manager"],
    });

    expect(checkRecordRepository.replaceDeviation).toHaveBeenCalledWith(
      TX,
      RECORD_ID,
      expect.objectContaining({
        answers: [
          { answerId: "a_manager", label: "Notified manager", position: 0 },
        ],
      }),
    );
  });
});

describe("update", () => {
  function found(overrides: Record<string, unknown> = {}) {
    return {
      record: makeRecordRow(overrides),
      definition: FRIDGE,
      availableAt: Temporal.Instant.from("2026-08-19T00:00:00Z"),
    };
  }

  it("404s when the record is not found within the location scope", async () => {
    checkRecordRepository.findRecordForWrite.mockResolvedValue(null);

    await expect(
      checkRecordService.update(fakeDb(), WRITE_SCOPE, {
        values: { temperature: 3 },
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("replaces the answers and readings, re-judged against the record's own limits", async () => {
    checkRecordRepository.findRecordForWrite.mockResolvedValue(found());

    const result = await checkRecordService.update(fakeDb(), WRITE_SCOPE, {
      values: { temperature: 9 },
      correctiveNote: "Called the engineer",
    });

    expect(checkRecordRepository.updateRecordAnswers).toHaveBeenCalledWith(
      TX,
      { recordId: RECORD_ID },
      null,
      expect.objectContaining({
        result: "fail",
        recordedAt: NOW,
        recordedByUserId: USER_ID,
      }),
    );
    expect(result.result).toBe("fail");
    expect(checkRecordRepository.replaceReadings).toHaveBeenCalledWith(
      TX,
      RECORD_ID,
      [expect.objectContaining({ value: "9", fails: true })],
    );
  });

  it("refuses an unseen record before touching its readings and deviation", async () => {
    checkRecordRepository.findRecordForWrite.mockResolvedValue(found());
    checkRecordRepository.updateRecordAnswers.mockResolvedValue(null);

    await expect(
      checkRecordService.update(fakeDb(), WRITE_SCOPE, {
        values: { temperature: 3 },
        seenRecordedAt: "2026-08-19T11:00:00.000Z",
      }),
    ).rejects.toMatchObject({
      code: API_ERROR_CODE.CHECK_RECORD_ALREADY_EXISTS,
    });
    expect(checkRecordRepository.updateRecordAnswers).toHaveBeenCalledWith(
      TX,
      { recordId: RECORD_ID },
      Temporal.Instant.from("2026-08-19T11:00:00Z"),
      expect.anything(),
    );
    expect(checkRecordRepository.replaceReadings).not.toHaveBeenCalled();
    expect(checkRecordRepository.replaceDeviation).not.toHaveBeenCalled();
  });

  it("reactivates a voided record", async () => {
    checkRecordRepository.findRecordForWrite.mockResolvedValue(
      found({
        voidedAt: Temporal.Instant.from("2026-08-19T09:00:00Z"),
        voidedByUserId: USER_ID,
      }),
    );

    const result = await checkRecordService.update(fakeDb(), WRITE_SCOPE, {
      values: { temperature: 3 },
    });

    expect(result.active).toBe(true);
    expect(result.voidedAt).toBeNull();
  });
});

describe("remove", () => {
  it("404s an already-voided record", async () => {
    checkRecordRepository.findRecordForWrite.mockResolvedValue({
      record: makeRecordRow({ voidedAt: NOW, voidedByUserId: USER_ID }),
      definition: FRIDGE,
      availableAt: null,
    });

    await expect(
      checkRecordService.remove(fakeDb(), WRITE_SCOPE),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(checkRecordRepository.voidActiveRecord).not.toHaveBeenCalled();
  });

  it("voids the active record, keeping its answers", async () => {
    checkRecordRepository.findRecordForWrite.mockResolvedValue({
      record: makeRecordRow(),
      definition: FRIDGE,
      availableAt: null,
    });
    checkRecordRepository.voidActiveRecord.mockResolvedValue(
      makeRecordRow({
        values: {
          temperature: {
            type: "measurement",
            value: 3,
            unit: "celsius",
            min: 0,
            max: 5,
            fails: false,
          },
        },
        voidedAt: NOW,
        voidedByUserId: USER_ID,
      }),
    );

    const result = await checkRecordService.remove(fakeDb(), WRITE_SCOPE);

    expect(result.active).toBe(false);
    expect(result.values.temperature).toMatchObject({ value: 3 });
    expect(checkRecordRepository.replaceReadings).not.toHaveBeenCalled();
  });
});

describe("createOnDemand", () => {
  const CHECK_ID = "00000000-0000-4000-8000-0000000000a3";
  const ON_DEMAND_SCOPE = {
    organizationId: ORG_ID,
    locationId: LOCATION_ID,
    checkId: CHECK_ID,
    actorUserId: USER_ID,
    timeZone: TZ,
  };

  function makeCheck(
    overrides: Record<string, unknown> = {},
    definition: FormDefinition = FRIDGE,
  ) {
    return {
      check: {
        id: CHECK_ID,
        organizationId: ORG_ID,
        name: "Cooling log",
        category: "temperature",
        appliesTo: "per_item",
        onDemand: true,
        archivedAt: null,
        createdAt: Temporal.Instant.from("2026-08-01T00:00:00Z"),
        updatedAt: Temporal.Instant.from("2026-08-01T00:00:00Z"),
        ...overrides,
      },
      latestVersion: {
        id: VERSION_ID,
        checkId: CHECK_ID,
        version: 1,
        definition,
        createdAt: Temporal.Instant.from("2026-08-01T00:00:00Z"),
      },
    };
  }

  function input(overrides: Record<string, unknown> = {}) {
    return {
      values: { temperature: 2 },
      checkVersionId: VERSION_ID,
      targetId: TARGET_ID,
      entryDate: "2026-08-19",
      entryTime: "14:40",
      ...overrides,
    };
  }

  beforeEach(() => {
    targetRepository.findActiveItem.mockResolvedValue({
      targetId: TARGET_ID,
      targetName: "Blast chiller",
      targetAreaId: null,
      targetAreaName: null,
    });
  });

  it("snapshots the room the item stands in", async () => {
    checkRepository.findActiveWithLatestVersion.mockResolvedValue(makeCheck());
    targetRepository.findActiveItem.mockResolvedValue({
      targetId: TARGET_ID,
      targetName: "Blast chiller",
      targetAreaId: AREA_ID,
      targetAreaName: "Cold store",
    });

    await checkRecordService.createOnDemand(fakeDb(), ON_DEMAND_SCOPE, input());

    expect(checkRecordRepository.insertRecord).toHaveBeenCalledWith(
      TX,
      expect.objectContaining({
        targetAreaId: AREA_ID,
        targetAreaName: "Cold store",
      }),
    );
  });

  it("stores a record with no schedule or occurrence, judged by the check's own limits", async () => {
    checkRepository.findActiveWithLatestVersion.mockResolvedValue(makeCheck());

    const result = await checkRecordService.createOnDemand(
      fakeDb(),
      ON_DEMAND_SCOPE,
      input({ values: { temperature: 4 } }),
    );

    expect(checkRepository.findActiveWithLatestVersion).toHaveBeenCalledWith(
      expect.anything(),
      LOCATION_ID,
      CHECK_ID,
    );
    expect(targetRepository.findActiveItem).toHaveBeenCalledWith(
      expect.anything(),
      LOCATION_ID,
      TARGET_ID,
    );
    expect(checkRecordRepository.insertRecord).toHaveBeenCalledWith(
      TX,
      expect.objectContaining({
        locationId: LOCATION_ID,
        occurrenceId: null,
        checkScheduleId: null,
        title: "Cooling log",
        checkVersionId: VERSION_ID,
        targetId: TARGET_ID,
        targetName: "Blast chiller",
        resolvedLimits: { temperature: { min: 0, max: 5 } },
        entryDate: "2026-08-19",
        entryTime: "14:40",
        recordedAt: NOW,
        result: "pass",
      }),
    );
    expect(result).toMatchObject({ kind: "on_demand", occurrenceId: null });
    expect(checkRecordRepository.replaceReadings).toHaveBeenCalledWith(
      TX,
      RECORD_ID,
      [expect.objectContaining({ targetId: TARGET_ID, value: "4" })],
    );
  });

  it("404s a check that is missing, archived or not loggable when needed", async () => {
    for (const found of [null, makeCheck({ onDemand: false })]) {
      checkRepository.findActiveWithLatestVersion.mockResolvedValue(found);

      await expect(
        checkRecordService.createOnDemand(fakeDb(), ON_DEMAND_SCOPE, input()),
      ).rejects.toBeInstanceOf(NotFoundError);
    }
    expect(checkRecordRepository.insertRecord).not.toHaveBeenCalled();
  });

  it("refuses answers filled against an older check version", async () => {
    checkRepository.findActiveWithLatestVersion.mockResolvedValue(makeCheck());

    const error = await checkRecordService
      .createOnDemand(
        fakeDb(),
        ON_DEMAND_SCOPE,
        input({ checkVersionId: "00000000-0000-4000-8000-0000000000e2" }),
      )
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ code: API_ERROR_CODE.CHECK_VERSION_CHANGED });
  });

  it("requires an active item at this location for a per-item check", async () => {
    checkRepository.findActiveWithLatestVersion.mockResolvedValue(makeCheck());

    await expect(
      checkRecordService.createOnDemand(
        fakeDb(),
        ON_DEMAND_SCOPE,
        input({ targetId: null }),
      ),
    ).rejects.toBeInstanceOf(NotFoundError);

    targetRepository.findActiveItem.mockResolvedValue(null);
    await expect(
      checkRecordService.createOnDemand(fakeDb(), ON_DEMAND_SCOPE, input()),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("refuses an item for a whole-location check", async () => {
    checkRepository.findActiveWithLatestVersion.mockResolvedValue(
      makeCheck({ appliesTo: "location" }, CLEANING),
    );

    await expect(
      checkRecordService.createOnDemand(
        fakeDb(),
        ON_DEMAND_SCOPE,
        input({ values: { cleaned: true } }),
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses an entry in the future", async () => {
    checkRepository.findActiveWithLatestVersion.mockResolvedValue(makeCheck());

    await expect(
      checkRecordService.createOnDemand(
        fakeDb(),
        ON_DEMAND_SCOPE,
        input({ entryTime: "15:30" }),
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
