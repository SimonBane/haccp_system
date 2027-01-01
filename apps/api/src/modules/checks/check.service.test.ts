import type { FormDefinition, UpdateCheckInput } from "@haccp/shared";
import { instantToIso } from "@haccp/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "../../core/errors/app-errors.js";

const checkRepository = vi.hoisted(() => ({
  findActiveWithLatestVersion: vi.fn(),
  updateActive: vi.fn(),
  archiveActive: vi.fn(),
  archiveActiveSchedulesByCheck: vi.fn(),
  findActiveScheduleIdsByCheck: vi.fn(),
  insertVersion: vi.fn(),
}));
const checkScheduleRepository = vi.hoisted(() => ({
  findActiveVersionsByCheckAndLocation: vi.fn(),
  findActiveTargetIdsAtLocation: vi.fn(),
  archiveManyByIdsAndLocation: vi.fn(),
  findManyActiveWithCheckByCheckAndLocation: vi.fn(),
  findTargetsByScheduleIds: vi.fn(),
  insert: vi.fn(),
  replaceTargets: vi.fn(),
}));
const reminderRepository = vi.hoisted(() => ({
  findByCheckIds: vi.fn(),
  syncForCheck: vi.fn(),
}));
const checkOccurrenceService = vi.hoisted(() => ({
  reconcileScheduleIds: vi.fn(),
}));

vi.mock("./check.repository.js", () => ({ checkRepository }));
vi.mock("../check-schedules/check-schedule.repository.js", () => ({
  checkScheduleRepository,
}));
vi.mock("../reminders/reminder.repository.js", () => ({ reminderRepository }));
vi.mock("../check-occurrences/check-occurrence.service.js", () => ({
  checkOccurrenceService,
}));

const { checkService } = await import("./check.service.js");

const LOCATION_ID = "00000000-0000-4000-8000-0000000000b1";
const CHECK_ID = "00000000-0000-4000-8000-0000000000d1";
const SCHEDULE_ID = "00000000-0000-4000-8000-0000000000f1";
const scope = {
  organizationId: "00000000-0000-4000-8000-0000000000a1",
  locationId: LOCATION_ID,
  timeZone: "Europe/Sofia",
};

const dbHandle: { transaction: (fn: (tx: unknown) => unknown) => unknown } = {
  transaction: (fn) => fn(dbHandle),
};
const db = dbHandle as never;

const definition: FormDefinition = {
  fields: [{ id: "done", type: "checkbox", label: "Done", required: true }],
  correctiveAction: "required_on_fail",
};
const UPDATED_AT = Temporal.Instant.from("2026-10-01T00:00:00Z");

function stored(overrides: { onDemand?: boolean } = {}) {
  return {
    check: {
      id: CHECK_ID,
      locationId: LOCATION_ID,
      name: "Cleaning",
      category: "cleaning",
      appliesTo: "location",
      onDemand: overrides.onDemand ?? false,
      archivedAt: null,
      createdAt: UPDATED_AT,
      updatedAt: UPDATED_AT,
    },
    latestVersion: {
      id: "00000000-0000-4000-8000-0000000000e1",
      checkId: CHECK_ID,
      locationId: LOCATION_ID,
      version: 1,
      definition,
      hasMeasurement: false,
      createdAt: UPDATED_AT,
    },
  };
}

function save(overrides: Partial<UpdateCheckInput> = {}): UpdateCheckInput {
  return {
    name: "Cleaning",
    category: "cleaning",
    appliesTo: "location",
    onDemand: false,
    definition,
    schedules: [],
    base: { updatedAt: instantToIso(UPDATED_AT), schedules: [] },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  checkRepository.findActiveWithLatestVersion.mockResolvedValue(stored());
  checkRepository.findActiveScheduleIdsByCheck.mockResolvedValue([SCHEDULE_ID]);
  checkRepository.archiveActiveSchedulesByCheck.mockResolvedValue([
    SCHEDULE_ID,
  ]);
  checkScheduleRepository.findActiveVersionsByCheckAndLocation.mockResolvedValue(
    [],
  );
  checkScheduleRepository.findActiveTargetIdsAtLocation.mockResolvedValue(
    new Set(),
  );
  checkScheduleRepository.archiveManyByIdsAndLocation.mockResolvedValue([]);
  checkScheduleRepository.findManyActiveWithCheckByCheckAndLocation.mockResolvedValue(
    [],
  );
  checkScheduleRepository.findTargetsByScheduleIds.mockResolvedValue([]);
  checkScheduleRepository.insert.mockResolvedValue({ id: SCHEDULE_ID });
  reminderRepository.findByCheckIds.mockResolvedValue([]);
});

describe("checkService.delete", () => {
  it("archives the check and reconciles the schedules it stopped", async () => {
    checkRepository.archiveActive.mockResolvedValue(true);

    await checkService.delete(db, scope, CHECK_ID);

    expect(checkRepository.archiveActive).toHaveBeenCalledWith(
      db,
      LOCATION_ID,
      CHECK_ID,
    );
    expect(checkOccurrenceService.reconcileScheduleIds).toHaveBeenCalledWith(
      db,
      { scheduleIds: [SCHEDULE_ID], timeZone: scope.timeZone },
    );
  });

  it("is not found when there is no active check", async () => {
    checkRepository.archiveActive.mockResolvedValue(false);

    await expect(
      checkService.delete(db, scope, CHECK_ID),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(
      checkRepository.archiveActiveSchedulesByCheck,
    ).not.toHaveBeenCalled();
  });
});

describe("checkService.update", () => {
  it("renames the upcoming checks of its schedules when the name changes", async () => {
    await checkService.update(
      db,
      scope,
      CHECK_ID,
      save({ name: "Deep clean" }),
    );

    expect(checkOccurrenceService.reconcileScheduleIds).toHaveBeenCalledWith(
      db,
      { scheduleIds: [SCHEDULE_ID], timeZone: scope.timeZone },
    );
  });

  it("leaves upcoming checks alone when neither the name nor the fields changed", async () => {
    await checkService.update(db, scope, CHECK_ID, save());

    expect(checkRepository.findActiveScheduleIdsByCheck).not.toHaveBeenCalled();
    expect(checkOccurrenceService.reconcileScheduleIds).toHaveBeenCalledWith(
      db,
      { scheduleIds: [], timeZone: scope.timeZone },
    );
  });

  it("stops every schedule when the check switches to logging when needed", async () => {
    await checkService.update(db, scope, CHECK_ID, save({ onDemand: true }));

    expect(checkRepository.archiveActiveSchedulesByCheck).toHaveBeenCalledWith(
      db,
      CHECK_ID,
    );
    expect(checkOccurrenceService.reconcileScheduleIds).toHaveBeenCalledWith(
      db,
      { scheduleIds: [SCHEDULE_ID], timeZone: scope.timeZone },
    );
  });

  it("stops nothing for a check already logged when needed", async () => {
    checkRepository.findActiveWithLatestVersion.mockResolvedValue(
      stored({ onDemand: true }),
    );

    await checkService.update(db, scope, CHECK_ID, save({ onDemand: true }));

    expect(
      checkRepository.archiveActiveSchedulesByCheck,
    ).not.toHaveBeenCalled();
  });

  it("leaves reminders alone when a save with a schedule does not mention them", async () => {
    await checkService.update(
      db,
      scope,
      CHECK_ID,
      save({
        schedules: [
          {
            weekdays: ["monday"],
            scheduledTimes: ["08:00"],
            targets: [],
            completionOpensBeforeMinutes: 0,
            completionDueAfterMinutes: null,
          },
        ],
      }),
    );

    expect(checkScheduleRepository.insert).toHaveBeenCalled();
    expect(reminderRepository.syncForCheck).not.toHaveBeenCalled();
  });

  it("is not found for an archived or foreign check", async () => {
    checkRepository.findActiveWithLatestVersion.mockResolvedValue(null);

    await expect(
      checkService.update(db, scope, CHECK_ID, save()),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
