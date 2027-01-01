import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FormDefinition } from "@haccp/shared";
import { InternalError } from "../../core/errors/app-errors.js";
import { instantToIso } from "@haccp/shared";

const locationRepository = vi.hoisted(() => ({
  findOrganizationContextByLocationId: vi.fn(),
}));
const organizationRepository = vi.hoisted(() => ({
  findAllActive: vi.fn(),
}));
const checkScheduleRepository = vi.hoisted(() => ({
  findActiveSourcesByIds: vi.fn(),
  findActiveIdsByOrganization: vi.fn(),
}));
const checkOccurrenceRepository = vi.hoisted(() => ({
  findByScheduleIds: vi.fn(),
  findRecordedOccurrenceIds: vi.fn(),
  insertMany: vi.fn(),
  updateDetails: vi.fn(),
  lockByIds: vi.fn(),
  deleteByIds: vi.fn(),
}));

vi.mock("../locations/location.repository.js", () => ({ locationRepository }));
vi.mock("../organizations/organization.repository.js", () => ({
  organizationRepository,
}));
vi.mock("../check-schedules/check-schedule.repository.js", () => ({
  checkScheduleRepository,
}));
vi.mock("./check-occurrence.repository.js", () => ({
  checkOccurrenceRepository,
}));

const { checkOccurrenceService } =
  await import("./check-occurrence.service.js");
type CheckScheduleSourceRow =
  import("../check-schedules/check-schedule.repository.js").CheckScheduleSourceRow;
type CheckOccurrenceRow =
  import("./check-occurrence.repository.js").CheckOccurrenceRow;

const TZ = "Europe/Sofia";
const LOCATION_ID = "00000000-0000-4000-8000-0000000000l1";
const SCHEDULE_ID = "00000000-0000-4000-8000-0000000000t1";
const ORG_ID = "00000000-0000-4000-8000-0000000000o1";
const VERSION_ID = "00000000-0000-4000-8000-0000000000v1";
const TARGET_A = "00000000-0000-4000-8000-0000000000a1";
const TARGET_B = "00000000-0000-4000-8000-0000000000a2";
const AREA_ID = "00000000-0000-4000-8000-0000000000r1";
const NO_AREA = { targetAreaId: null, targetAreaName: null };

const CLEANING: FormDefinition = {
  fields: [
    { id: "cleaned", type: "checkbox", label: "Cleaned", required: true },
  ],
  correctiveAction: "required_on_fail",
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
const ALL_WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

const db = {} as never;

function makeSource(
  overrides: Partial<CheckScheduleSourceRow> = {},
): CheckScheduleSourceRow {
  return {
    id: SCHEDULE_ID,
    locationId: LOCATION_ID,
    title: "Wipe counters",
    weekdays: ALL_WEEKDAYS,
    scheduledTimes: ["08:00"],
    completionOpensBeforeMinutes: 1440,
    completionDueAfterMinutes: 0,
    createdAt: Temporal.Instant.from("2020-01-01T00:00:00Z"),
    checkVersionId: VERSION_ID,
    definition: CLEANING,
    targets: [],
    ...overrides,
  };
}

function makeExistingRow(
  overrides: Partial<CheckOccurrenceRow> = {},
): CheckOccurrenceRow {
  return {
    id: "00000000-0000-4000-8000-0000000000x1",
    locationId: LOCATION_ID,
    checkScheduleId: SCHEDULE_ID,
    occurrenceDate: "2026-08-19",
    scheduledTime: "08:00",
    // Default schedule settings (1440 before / 0 after) put availableAt at the
    // start of the Sofia-local day and dueAt at the scheduled instant.
    availableAt: Temporal.Instant.from("2026-08-18T21:00:00Z"),
    dueAt: Temporal.Instant.from("2026-08-19T05:00:00Z"),
    title: "Wipe counters",
    checkVersionId: VERSION_ID,
    targetId: null,
    targetName: null,
    targetAreaId: null,
    targetAreaName: null,
    resolvedLimits: {},
    createdAt: Temporal.Instant.from("2020-01-01T00:00:00Z"),
    ...overrides,
  };
}

function defaultRepos(): void {
  checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([]);
  checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([]);
  checkOccurrenceRepository.findRecordedOccurrenceIds.mockResolvedValue(
    new Set(),
  );
  checkOccurrenceRepository.insertMany.mockResolvedValue([]);
  checkOccurrenceRepository.updateDetails.mockResolvedValue(undefined);
  checkOccurrenceRepository.lockByIds.mockImplementation(
    (_db: unknown, ids: string[]) => Promise.resolve(ids),
  );
  checkOccurrenceRepository.deleteByIds.mockResolvedValue(undefined);
}

beforeEach(() => {
  vi.clearAllMocks();
  defaultRepos();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("reconcileScheduleIds — window and expansion", () => {
  it("materializes exactly the current organization-local date plus the next 13", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T10:00:00Z")); // 13:00 Sofia (summer, UTC+3)

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({ scheduledTimes: ["09:00"] }),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
      occurrenceDate: string;
    }[];
    const dates = [
      ...new Set(inserted.map((row) => row.occurrenceDate)),
    ].sort();

    expect(dates).toHaveLength(14);
    expect(dates[0]).toBe("2026-08-19");
    expect(dates[13]).toBe("2026-09-01");
  });

  it("expands only matching weekdays, across every scheduled time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T05:00:00Z")); // 08:00 Sofia, before either slot

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({ weekdays: ["monday"], scheduledTimes: ["09:00", "08:00"] }),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
      occurrenceDate: string;
      scheduledTime: string;
    }[];

    // A 14-day window always contains exactly two of any given weekday.
    expect(inserted).toHaveLength(4);
    const mondayDates = [...new Set(inserted.map((row) => row.occurrenceDate))];
    expect(mondayDates).toEqual(["2026-08-24", "2026-08-31"]);
    expect(inserted.map((row) => row.scheduledTime).sort()).toEqual([
      "08:00",
      "08:00",
      "09:00",
      "09:00",
    ]);
  });

  it("excludes a slot that was due before the schedule existed, but keeps later ones", async () => {
    // Local now: 2026-08-19T13:00 Sofia — after today's 09:00 slot.
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T10:00:00Z"));

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        scheduledTimes: ["09:00"],
        createdAt: Temporal.Instant.from("2026-08-19T10:00:00Z"), // created just now, this afternoon
      }),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
      occurrenceDate: string;
    }[];

    expect(inserted.some((row) => row.occurrenceDate === "2026-08-19")).toBe(
      false,
    );
    expect(inserted.some((row) => row.occurrenceDate === "2026-08-20")).toBe(
      true,
    );
  });

  it("restores a legitimate missed occurrence when the schedule existed before dueAt (delayed job)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T10:00:00Z")); // after today's 09:00 slot, Sofia

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        scheduledTimes: ["09:00"],
        createdAt: Temporal.Instant.from("2020-01-01T00:00:00Z"), // long-existing schedule
      }),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
      occurrenceDate: string;
    }[];

    expect(inserted.some((row) => row.occurrenceDate === "2026-08-19")).toBe(
      true,
    );
  });

  it("resolves a DST-gap wall clock to a real instant instead of throwing or dropping the slot", async () => {
    // 2026-03-29 is a Sunday; Sofia springs forward at 03:00 local that day.
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-03-27T10:00:00Z"));

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({ weekdays: ["sunday"], scheduledTimes: ["03:30"] }),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
      occurrenceDate: string;
      dueAt: Temporal.Instant;
    }[];
    const gapDayRow = inserted.find(
      (row) => row.occurrenceDate === "2026-03-29",
    );

    expect(gapDayRow).toBeDefined();
    expect(Number.isNaN(gapDayRow!.dueAt.epochMilliseconds)).toBe(false);
    // 03:30 local does not exist; matches wallClockToInstant's own resolution directly.
    expect(instantToIso(gapDayRow!.dueAt)).toBe("2026-03-29T01:30:00.000Z");
  });
});

describe("reconcileScheduleIds — completion window derivation", () => {
  it("computes availableAt before the scheduled instant and dueAt after it from the schedule's window", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        weekdays: ["wednesday"],
        scheduledTimes: ["08:00"],
        completionOpensBeforeMinutes: 30,
        completionDueAfterMinutes: 60,
      }),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
      occurrenceDate: string;
      availableAt: Temporal.Instant;
      dueAt: Temporal.Instant | null;
    }[];
    const row = inserted.find((r) => r.occurrenceDate === "2026-08-19")!;

    // 08:00 Sofia = 05:00Z; 30 minutes before = 04:30Z; 60 minutes after = 06:00Z.
    expect(instantToIso(row.availableAt)).toBe("2026-08-19T04:30:00.000Z");
    expect(row.dueAt && instantToIso(row.dueAt)).toBe(
      "2026-08-19T06:00:00.000Z",
    );
  });

  it("clamps availableAt to the start of the local day instead of opening on the previous date", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T00:00:00Z"));

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        weekdays: ["wednesday"],
        scheduledTimes: ["08:00"],
        completionOpensBeforeMinutes: 1440,
        completionDueAfterMinutes: 0,
      }),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
      occurrenceDate: string;
      availableAt: Temporal.Instant;
    }[];
    const row = inserted.find((r) => r.occurrenceDate === "2026-08-19")!;

    // Start of the Sofia-local day, not 1440 minutes before the 05:00Z scheduled instant.
    expect(instantToIso(row.availableAt)).toBe("2026-08-18T21:00:00.000Z");
  });

  it("stores a null dueAt for Never overdue instead of a second boolean flag", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        weekdays: ["wednesday"],
        scheduledTimes: ["08:00"],
        completionDueAfterMinutes: null,
      }),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
      occurrenceDate: string;
      dueAt: Temporal.Instant | null;
    }[];
    const row = inserted.find((r) => r.occurrenceDate === "2026-08-19")!;

    expect(row.dueAt).toBeNull();
  });

  it("uses the scheduled instant, not the later dueAt, as the creation-effective cutoff", async () => {
    // Scheduled instant (05:00Z) has already passed; a 120-minute deadline would push
    // dueAt (07:00Z) to still be ahead of "now" (06:00Z) — the slot must still be excluded.
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T06:00:00Z"));

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        weekdays: ["wednesday"],
        scheduledTimes: ["08:00"],
        completionDueAfterMinutes: 120,
        createdAt: Temporal.Instant.from("2026-08-19T06:00:00Z"), // created just now, after 08:00 Sofia
      }),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
      occurrenceDate: string;
    }[];

    expect(inserted.some((row) => row.occurrenceDate === "2026-08-19")).toBe(
      false,
    );
  });
});

describe("reconcileScheduleIds — stored-value comparison and protection", () => {
  it("retains an existing occurrence whose stored values still match", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z")); // before the 05:00Z (08:00 Sofia) dueAt

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({ weekdays: ["wednesday"], scheduledTimes: ["08:00"] }),
    ]);
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({
        occurrenceDate: "2026-08-19",
        dueAt: Temporal.Instant.from("2026-08-19T05:00:00Z"),
      }),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(checkOccurrenceRepository.updateDetails).not.toHaveBeenCalled();
    expect(checkOccurrenceRepository.lockByIds).not.toHaveBeenCalled();
    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0]?.[1] as
      | { occurrenceDate: string }[]
      | undefined;
    expect(
      inserted?.some((row) => row.occurrenceDate === "2026-08-19"),
    ).toBeFalsy();
  });

  it("updates an existing occurrence in place when its stored title changed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z")); // before the 05:00Z (08:00 Sofia) dueAt

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        weekdays: ["wednesday"],
        scheduledTimes: ["08:00"],
        title: "Wipe counters (renamed)",
      }),
    ]);
    const existingId = "00000000-0000-4000-8000-0000000000x9";
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({
        id: existingId,
        occurrenceDate: "2026-08-19",
        availableAt: Temporal.Instant.from("2026-08-19T04:30:00Z"), // still ahead of "now" — unprotected
        dueAt: Temporal.Instant.from("2026-08-19T05:00:00Z"),
        title: "Wipe counters",
      }),
    ]);

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.updateDetails).toHaveBeenCalledWith(db, [
      expect.objectContaining({
        occurrenceDate: "2026-08-19",
        title: "Wipe counters (renamed)",
      }),
    ]);
    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ updated: 1, replaced: 0, deleted: 0 });
  });

  it("never touches a recorded occurrence, even with mismatched values and its dueAt already passed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T10:00:00Z"));

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        weekdays: ALL_WEEKDAYS,
        scheduledTimes: ["08:00"],
        title: "Renamed",
      }),
    ]);
    const existingId = "00000000-0000-4000-8000-0000000000x4";
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({
        id: existingId,
        occurrenceDate: "2026-08-19",
        dueAt: Temporal.Instant.from("2026-08-19T05:00:00Z"), // already past
        title: "Original",
      }),
    ]);
    checkOccurrenceRepository.findRecordedOccurrenceIds.mockResolvedValue(
      new Set([existingId]),
    );

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(checkOccurrenceRepository.updateDetails).not.toHaveBeenCalled();
    expect(summary.replaced).toBe(0);
  });

  it("updates an unrecorded occurrence even once its availableAt has passed — only a record locks values in", async () => {
    // availableAt (08-18T21:00Z) and dueAt (08-19T05:00Z) are both already past "now", but
    // with no record the stale stored title must still be corrected to match the schedule.
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T10:00:00Z"));

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        weekdays: ALL_WEEKDAYS,
        scheduledTimes: ["08:00"],
        title: "Renamed",
      }),
    ]);
    const existingId = "00000000-0000-4000-8000-0000000000x5";
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({
        id: existingId,
        occurrenceDate: "2026-08-19",
        title: "Original",
      }),
    ]);

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.updateDetails).toHaveBeenCalledWith(db, [
      expect.objectContaining({
        occurrenceDate: "2026-08-19",
        title: "Renamed",
      }),
    ]);
    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ updated: 1, replaced: 0 });
  });

  it("updates an unrecorded, mismatched occurrence whether or not its availableAt has passed", async () => {
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        weekdays: ALL_WEEKDAYS,
        scheduledTimes: ["08:00"],
        title: "Renamed",
      }),
    ]);

    const availableAt = Temporal.Instant.from("2026-08-18T21:00:00Z");

    vi.useFakeTimers();
    vi.setSystemTime(availableAt.subtract({ milliseconds: 1 }));
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({ occurrenceDate: "2026-08-19", title: "Original" }),
    ]);

    const beforeSummary = await checkOccurrenceService.reconcileScheduleIds(
      db,
      {
        scheduleIds: [SCHEDULE_ID],
        timeZone: TZ,
      },
    );
    expect(checkOccurrenceRepository.updateDetails).toHaveBeenCalledWith(db, [
      expect.objectContaining({
        occurrenceDate: "2026-08-19",
        title: "Renamed",
      }),
    ]);
    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(beforeSummary).toMatchObject({ updated: 1, replaced: 0 });

    vi.clearAllMocks();
    defaultRepos();
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        weekdays: ALL_WEEKDAYS,
        scheduledTimes: ["08:00"],
        title: "Renamed",
      }),
    ]);
    vi.setSystemTime(availableAt.add({ milliseconds: 1 }));
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({ occurrenceDate: "2026-08-19", title: "Original" }),
    ]);

    const afterSummary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });
    expect(checkOccurrenceRepository.updateDetails).toHaveBeenCalledWith(db, [
      expect.objectContaining({
        occurrenceDate: "2026-08-19",
        title: "Renamed",
      }),
    ]);
    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(afterSummary).toMatchObject({ updated: 1, replaced: 0 });
  });

  it("never touches a protected occurrence with any check_records row, including voided", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T05:00:00Z"));

    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        weekdays: ALL_WEEKDAYS,
        scheduledTimes: ["08:00"],
        title: "Renamed",
      }),
    ]);
    const existingId = "00000000-0000-4000-8000-0000000000x2";
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({
        id: existingId,
        occurrenceDate: "2026-08-19",
        dueAt: Temporal.Instant.from("2026-08-19T09:00:00Z"), // still in the future
        title: "Original",
      }),
    ]);
    checkOccurrenceRepository.findRecordedOccurrenceIds.mockResolvedValue(
      new Set([existingId]),
    );

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(checkOccurrenceRepository.updateDetails).not.toHaveBeenCalled();
    expect(summary.replaced).toBe(0);
  });

  it("locks the rows before updating them, then skips any deleted or recorded meanwhile", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({ title: "Renamed" }),
    ]);
    const [kept, recorded, gone] = [
      "00000000-0000-4000-8000-0000000000x6",
      "00000000-0000-4000-8000-0000000000x7",
      "00000000-0000-4000-8000-0000000000x8",
    ];
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({ id: kept, occurrenceDate: "2026-08-19" }),
      makeExistingRow({ id: recorded, occurrenceDate: "2026-08-20" }),
      makeExistingRow({ id: gone, occurrenceDate: "2026-08-21" }),
    ]);
    checkOccurrenceRepository.lockByIds.mockResolvedValue([kept, recorded]);
    checkOccurrenceRepository.findRecordedOccurrenceIds
      .mockResolvedValueOnce(new Set())
      .mockResolvedValueOnce(new Set([recorded]));

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const { lockByIds, findRecordedOccurrenceIds, updateDetails } =
      checkOccurrenceRepository;
    expect(lockByIds).toHaveBeenCalledWith(db, [kept, recorded, gone]);
    expect(findRecordedOccurrenceIds).toHaveBeenLastCalledWith(db, [
      kept,
      recorded,
    ]);
    expect(updateDetails).toHaveBeenCalledWith(db, [
      expect.objectContaining({ occurrenceDate: "2026-08-19" }),
    ]);
    // A read taken before the lock could miss a record still being inserted.
    expect(lockByIds.mock.invocationCallOrder[0]).toBeLessThan(
      findRecordedOccurrenceIds.mock.invocationCallOrder[1],
    );
    expect(summary.updated).toBe(1);
  });

  it("deletes an occurrence that is no longer desired (slot dropped or schedule archived)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T05:00:00Z"));

    // Schedule is no longer active for this schedule id, so no sources resolve.
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([]);
    const existingId = "00000000-0000-4000-8000-0000000000x3";
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({
        id: existingId,
        availableAt: Temporal.Instant.from("2026-08-19T06:00:00Z"), // still ahead of "now" — unprotected
        dueAt: Temporal.Instant.from("2026-08-19T09:00:00Z"),
      }),
    ]);

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.deleteByIds).toHaveBeenCalledWith(db, [
      existingId,
    ]);
    expect(summary.deleted).toBe(1);
    expect(summary.replaced).toBe(0);
  });

  it("keeps a no-longer-desired occurrence that already opened, even without a record", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T05:00:00Z"));

    // Schedule is no longer active for this schedule id, so no sources resolve.
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([]);
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({
        availableAt: Temporal.Instant.from("2026-08-19T04:00:00Z"), // already past "now"
        dueAt: Temporal.Instant.from("2026-08-19T09:00:00Z"),
      }),
    ]);

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(summary.deleted).toBe(0);
  });
});

describe("reconcileScheduleIds — targets and checks", () => {
  const fridgeSource = () =>
    makeSource({
      title: "Fridge round",
      definition: FRIDGE,
      targets: [
        {
          targetId: TARGET_A,
          targetName: "Dairy fridge",
          ...NO_AREA,
          limits: {},
        },
        {
          targetId: TARGET_B,
          targetName: "Fish fridge",
          ...NO_AREA,
          limits: { temperature: { min: 0, max: 2 } },
        },
      ],
    });

  function fridgeRow(overrides: Partial<CheckOccurrenceRow> = {}) {
    return makeExistingRow({
      title: "Fridge round",
      targetId: TARGET_A,
      targetName: "Dairy fridge",
      resolvedLimits: { temperature: { min: 0, max: 5 } },
      ...overrides,
    });
  }

  it("creates one occurrence per target per slot, each with its own resolved limits", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      fridgeSource(),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = (
      checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
        occurrenceDate: string;
        targetId: string;
        targetName: string;
        checkVersionId: string;
        resolvedLimits: unknown;
      }[]
    ).filter((row) => row.occurrenceDate === "2026-08-19");

    expect(inserted).toEqual([
      expect.objectContaining({
        targetId: TARGET_A,
        targetName: "Dairy fridge",
        checkVersionId: VERSION_ID,
        resolvedLimits: { temperature: { min: 0, max: 5 } },
      }),
      expect.objectContaining({
        targetId: TARGET_B,
        targetName: "Fish fridge",
        resolvedLimits: { temperature: { min: 0, max: 2 } },
      }),
    ]);
  });

  it("creates one untargeted occurrence per slot for a schedule with no targets", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource(),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const today = (
      checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
        occurrenceDate: string;
        targetId: string | null;
      }[]
    ).filter((row) => row.occurrenceDate === "2026-08-19");

    expect(today.map((row) => row.targetId)).toEqual([null]);
  });

  it("keeps a matching occurrence whose stored limits come back in another key order", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));
    const twoFields: FormDefinition = {
      ...FRIDGE,
      fields: [
        ...FRIDGE.fields,
        {
          ...FRIDGE.fields[0],
          id: "core",
        },
      ],
    };
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        title: "Fridge round",
        definition: twoFields,
        scheduledTimes: ["08:00"],
        weekdays: ["wednesday"],
        targets: [
          {
            targetId: TARGET_A,
            targetName: "Dairy fridge",
            ...NO_AREA,
            limits: {},
          },
        ],
      }),
    ]);
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      fridgeRow({
        resolvedLimits: {
          core: { min: 0, max: 5 },
          temperature: { min: 0, max: 5 },
        },
      }),
    ]);

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(checkOccurrenceRepository.updateDetails).not.toHaveBeenCalled();
    expect(summary.replaced).toBe(0);
  });

  it("updates an unrecorded occurrence whose target's limits changed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        title: "Fridge round",
        definition: FRIDGE,
        weekdays: ["wednesday"],
        targets: [
          {
            targetId: TARGET_A,
            targetName: "Dairy fridge",
            ...NO_AREA,
            limits: { temperature: { min: 1, max: 4 } },
          },
        ],
      }),
    ]);
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      fridgeRow(),
    ]);

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.updateDetails).toHaveBeenCalledWith(db, [
      expect.objectContaining({
        targetId: TARGET_A,
        resolvedLimits: { temperature: { min: 1, max: 4 } },
      }),
    ]);
    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ updated: 1, replaced: 0 });
  });

  it("replaces an unrecorded occurrence when the check has a newer version", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        weekdays: ["wednesday"],
        checkVersionId: "00000000-0000-4000-8000-0000000000v2",
      }),
    ]);
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow(),
    ]);

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.deleteByIds).toHaveBeenCalledWith(db, [
      "00000000-0000-4000-8000-0000000000x1",
    ]);
    expect(checkOccurrenceRepository.insertMany).toHaveBeenCalledWith(
      db,
      expect.arrayContaining([
        expect.objectContaining({
          occurrenceDate: "2026-08-19",
          checkVersionId: "00000000-0000-4000-8000-0000000000v2",
        }),
      ]),
    );
    expect(checkOccurrenceRepository.updateDetails).not.toHaveBeenCalled();
    expect(checkOccurrenceRepository.lockByIds).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ updated: 0, replaced: 1 });
  });

  it("retires a dropped target's unopened occurrence but keeps the others", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-18T12:00:00Z"));
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource({
        title: "Fridge round",
        definition: FRIDGE,
        weekdays: ["wednesday"],
        targets: [
          {
            targetId: TARGET_A,
            targetName: "Dairy fridge",
            ...NO_AREA,
            limits: {},
          },
        ],
      }),
    ]);
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      fridgeRow({ id: "00000000-0000-4000-8000-0000000000x1" }),
      fridgeRow({
        id: "00000000-0000-4000-8000-0000000000x2",
        targetId: TARGET_B,
        targetName: "Fish fridge",
        resolvedLimits: { temperature: { min: 0, max: 2 } },
      }),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.deleteByIds).toHaveBeenCalledWith(db, [
      "00000000-0000-4000-8000-0000000000x2",
    ]);
  });
});

describe("reconcileScheduleIds — rooms", () => {
  const roomSource = (areaName: string) =>
    makeSource({
      title: "Fridge round",
      definition: FRIDGE,
      weekdays: ["wednesday"],
      targets: [
        {
          targetId: TARGET_A,
          targetName: "Dairy fridge",
          targetAreaId: AREA_ID,
          targetAreaName: areaName,
          limits: {},
        },
      ],
    });

  it("snapshots the room each target stands in", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      roomSource("Cold store"),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
      targetAreaId: string;
      targetAreaName: string;
    }[];
    expect(inserted.length).toBeGreaterThan(0);
    for (const row of inserted) {
      expect(row).toMatchObject({
        targetAreaId: AREA_ID,
        targetAreaName: "Cold store",
      });
    }
  });

  it("leaves an untargeted occurrence without a room", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      makeSource(),
    ]);

    await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    const inserted = checkOccurrenceRepository.insertMany.mock.calls[0][1] as {
      targetAreaId: unknown;
      targetAreaName: unknown;
    }[];
    expect(inserted[0]).toMatchObject({
      targetAreaId: null,
      targetAreaName: null,
    });
  });

  it("updates an unrecorded occurrence whose room was renamed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      roomSource("Cold room"),
    ]);
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({
        title: "Fridge round",
        targetId: TARGET_A,
        targetName: "Dairy fridge",
        targetAreaId: AREA_ID,
        targetAreaName: "Cold store",
        resolvedLimits: { temperature: { min: 0, max: 5 } },
      }),
    ]);

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.updateDetails).toHaveBeenCalledWith(db, [
      expect.objectContaining({
        targetAreaId: AREA_ID,
        targetAreaName: "Cold room",
      }),
    ]);
    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ updated: 1, replaced: 0 });
  });

  it("updates an unrecorded occurrence whose target moved to another room", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-19T04:00:00Z"));
    checkScheduleRepository.findActiveSourcesByIds.mockResolvedValue([
      roomSource("Cold store"),
    ]);
    checkOccurrenceRepository.findByScheduleIds.mockResolvedValue([
      makeExistingRow({
        title: "Fridge round",
        targetId: TARGET_A,
        targetName: "Dairy fridge",
        resolvedLimits: { temperature: { min: 0, max: 5 } },
      }),
    ]);

    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [SCHEDULE_ID],
      timeZone: TZ,
    });

    expect(checkOccurrenceRepository.updateDetails).toHaveBeenCalledWith(db, [
      expect.objectContaining({
        targetAreaId: AREA_ID,
        targetAreaName: "Cold store",
      }),
    ]);
    expect(checkOccurrenceRepository.deleteByIds).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ updated: 1, replaced: 0 });
  });
});

describe("reconcileScheduleIds — validation", () => {
  it("rejects an invalid organization timezone", async () => {
    await expect(
      checkOccurrenceService.reconcileScheduleIds(db, {
        scheduleIds: [SCHEDULE_ID],
        timeZone: "Not/AZone",
      }),
    ).rejects.toBeInstanceOf(InternalError);
  });

  it("returns a zero summary without querying anything for an empty schedule scope", async () => {
    const summary = await checkOccurrenceService.reconcileScheduleIds(db, {
      scheduleIds: [],
      timeZone: TZ,
    });

    expect(summary).toEqual({
      processed: 0,
      created: 0,
      updated: 0,
      replaced: 0,
      deleted: 0,
    });
    expect(
      checkScheduleRepository.findActiveSourcesByIds,
    ).not.toHaveBeenCalled();
  });
});

describe("reconcileSchedule / reconcileSchedulesAtLocation / reconcileOrganization", () => {
  beforeEach(() => {
    locationRepository.findOrganizationContextByLocationId.mockResolvedValue({
      organizationId: ORG_ID,
      timeZone: TZ,
    });
  });

  it("reconcileSchedule resolves the owning organization and scopes to that one schedule", async () => {
    await checkOccurrenceService.reconcileSchedule(
      db,
      LOCATION_ID,
      SCHEDULE_ID,
    );

    expect(
      locationRepository.findOrganizationContextByLocationId,
    ).toHaveBeenCalledWith(db, LOCATION_ID);
    expect(checkScheduleRepository.findActiveSourcesByIds).toHaveBeenCalledWith(
      db,
      [SCHEDULE_ID],
    );
  });

  it("reconcileSchedule raises when the location has no organization", async () => {
    locationRepository.findOrganizationContextByLocationId.mockResolvedValue(
      null,
    );

    await expect(
      checkOccurrenceService.reconcileSchedule(db, LOCATION_ID, SCHEDULE_ID),
    ).rejects.toBeInstanceOf(InternalError);
  });

  it("reconcileSchedulesAtLocation scopes to the schedules it is given", async () => {
    await checkOccurrenceService.reconcileSchedulesAtLocation(db, LOCATION_ID, [
      SCHEDULE_ID,
    ]);

    expect(
      locationRepository.findOrganizationContextByLocationId,
    ).toHaveBeenCalledWith(db, LOCATION_ID);
    expect(checkScheduleRepository.findActiveSourcesByIds).toHaveBeenCalledWith(
      db,
      [SCHEDULE_ID],
    );
  });

  it("reconcileSchedulesAtLocation does nothing for no schedules", async () => {
    const summary = await checkOccurrenceService.reconcileSchedulesAtLocation(
      db,
      LOCATION_ID,
      [],
    );

    expect(summary).toEqual({
      processed: 0,
      created: 0,
      updated: 0,
      replaced: 0,
      deleted: 0,
    });
    expect(
      locationRepository.findOrganizationContextByLocationId,
    ).not.toHaveBeenCalled();
  });

  it("reconcileOrganization scopes to every active schedule in the organization", async () => {
    checkScheduleRepository.findActiveIdsByOrganization.mockResolvedValue([
      SCHEDULE_ID,
    ]);

    await checkOccurrenceService.reconcileOrganization(db, ORG_ID, TZ);

    expect(
      checkScheduleRepository.findActiveIdsByOrganization,
    ).toHaveBeenCalledWith(db, ORG_ID);
    expect(checkScheduleRepository.findActiveSourcesByIds).toHaveBeenCalledWith(
      db,
      [SCHEDULE_ID],
    );
  });
});

describe("reconcileAllOrganizations", () => {
  it("aggregates per-organization summaries and isolates a failing organization", async () => {
    organizationRepository.findAllActive.mockResolvedValue([
      { id: "org-a", timeZone: TZ },
      { id: "org-b", timeZone: TZ },
    ]);

    const reconcileOrgSpy = vi
      .spyOn(checkOccurrenceService, "reconcileOrganization")
      .mockResolvedValueOnce({
        processed: 2,
        created: 1,
        updated: 3,
        replaced: 0,
        deleted: 0,
      })
      .mockRejectedValueOnce(new Error("boom"));

    const fakeDb = {
      transaction: (fn: (tx: unknown) => unknown) => fn(fakeDb),
    } as never;

    const result =
      await checkOccurrenceService.reconcileAllOrganizations(fakeDb);

    expect(result).toEqual({
      organizations: 2,
      processed: 2,
      created: 1,
      updated: 3,
      replaced: 0,
      deleted: 0,
    });
    expect(reconcileOrgSpy).toHaveBeenCalledTimes(2);

    reconcileOrgSpy.mockRestore();
  });
});
