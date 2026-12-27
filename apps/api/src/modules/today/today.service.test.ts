import { describe, expect, it, vi } from "vitest";
import { InternalError } from "../../core/errors/app-errors.js";

const todayRepository = vi.hoisted(() => ({
  findOccurrencesWithRecords: vi.fn(),
  findOnDemandEntries: vi.fn().mockResolvedValue([]),
}));

const checkRepository = vi.hoisted(() => ({
  findVersionSummariesByIds: vi.fn().mockResolvedValue([]),
  findManyActiveOnDemandWithLatestVersion: vi.fn().mockResolvedValue([]),
}));

const targetRepository = vi.hoisted(() => ({
  findActiveItemsByLocation: vi.fn().mockResolvedValue([]),
}));

vi.mock("./today.repository.js", () => ({ todayRepository }));
vi.mock("../checks/check.repository.js", () => ({ checkRepository }));
vi.mock("../targets/target.repository.js", () => ({ targetRepository }));

const { todayService } = await import("./today.service.js");

const LOCATION = "00000000-0000-4000-8000-0000000000l1";
const USER = "00000000-0000-4000-8000-0000000000u1";

function occurrenceRow(overrides: Record<string, unknown> = {}) {
  return {
    occurrenceId: "00000000-0000-4000-8000-00000000000a",
    recordId: null,
    checkScheduleId: "00000000-0000-4000-8000-00000000000t",
    title: "Wipe counters",
    checkVersionId: "00000000-0000-4000-8000-0000000000f1",
    targetId: null,
    targetName: null,
    resolvedLimits: {},
    scheduledTime: "07:00",
    occurrenceDate: "2026-01-15",
    availableAt: Temporal.Instant.from("2026-01-15T00:00:00Z"),
    dueAt: Temporal.Instant.from("2026-01-15T07:00:00Z"),
    recordedAt: null,
    recordedByUserId: null,
    recordedByFirstName: null,
    recordedByLastName: null,
    voidedAt: null,
    result: null,
    values: null,
    ...overrides,
  };
}

describe("todayService.getToday — timezone guard", () => {
  it("rejects a read for an invalid organization timezone", async () => {
    await expect(
      todayService.getToday(
        {} as never,
        LOCATION,
        "2026-01-15",
        USER,
        "Not/AZone",
      ),
    ).rejects.toBeInstanceOf(InternalError);

    expect(todayRepository.findOccurrencesWithRecords).not.toHaveBeenCalled();
  });
});

describe("todayService.getToday — grouping", () => {
  it("groups occurrences into morning/afternoon/evening by scheduled time", async () => {
    todayRepository.findOccurrencesWithRecords.mockResolvedValueOnce([
      occurrenceRow({
        occurrenceId: "00000000-0000-4000-8000-00000000000a",
        scheduledTime: "07:00",
      }),
      occurrenceRow({
        occurrenceId: "00000000-0000-4000-8000-00000000000b",
        scheduledTime: "14:00",
      }),
      occurrenceRow({
        occurrenceId: "00000000-0000-4000-8000-00000000000c",
        scheduledTime: "19:00",
      }),
    ]);

    const result = await todayService.getToday(
      {} as never,
      LOCATION,
      "2026-01-15",
      USER,
      "Europe/Sofia",
    );

    expect(result.sections.morning).toHaveLength(1);
    expect(result.sections.afternoon).toHaveLength(1);
    expect(result.sections.evening).toHaveLength(1);
    expect(result.date).toBe("2026-01-15");
    expect(result.locationId).toBe(LOCATION);
    expect(result.currentUserId).toBe(USER);
  });

  it("looks up each check version once, however many occurrences use it", async () => {
    todayRepository.findOccurrencesWithRecords.mockResolvedValueOnce([
      occurrenceRow({ occurrenceId: "00000000-0000-4000-8000-00000000000a" }),
      occurrenceRow({ occurrenceId: "00000000-0000-4000-8000-00000000000b" }),
    ]);

    await todayService.getToday(
      {} as never,
      LOCATION,
      "2026-01-15",
      USER,
      "Europe/Sofia",
    );

    expect(checkRepository.findVersionSummariesByIds).toHaveBeenCalledWith({}, [
      "00000000-0000-4000-8000-0000000000f1",
    ]);
  });

  it("reads the location's occurrences and on-demand entries for the date", async () => {
    todayRepository.findOccurrencesWithRecords.mockResolvedValueOnce([]);

    await todayService.getToday(
      {} as never,
      LOCATION,
      "2026-01-15",
      USER,
      "Europe/Sofia",
    );

    expect(todayRepository.findOccurrencesWithRecords).toHaveBeenCalledWith(
      {},
      LOCATION,
      "2026-01-15",
    );
    expect(todayRepository.findOnDemandEntries).toHaveBeenCalledWith(
      {},
      LOCATION,
      "2026-01-15",
    );
  });

  it("lists the location's on-demand checks and items with their versions", async () => {
    const VERSION = "00000000-0000-4000-8000-0000000000f9";
    todayRepository.findOccurrencesWithRecords.mockResolvedValueOnce([]);
    checkRepository.findManyActiveOnDemandWithLatestVersion.mockResolvedValueOnce(
      [
        {
          check: {
            id: "00000000-0000-4000-8000-0000000000f8",
            name: "Cooling log",
            appliesTo: "per_item",
            onDemand: true,
          },
          latestVersion: {
            id: VERSION,
            definition: {
              fields: [
                {
                  id: "temperature",
                  type: "measurement",
                  label: "Core temperature",
                  required: true,
                  parameter: "temperature",
                  unit: "celsius",
                  limits: { min: null, max: 5 },
                },
              ],
              correctiveAction: "optional",
            },
          },
        },
      ],
    );
    targetRepository.findActiveItemsByLocation.mockResolvedValueOnce([
      {
        targetId: "00000000-0000-4000-8000-0000000000e1",
        targetName: "Walls",
        targetLabel: "Kitchen › Walls",
      },
    ]);

    const response = await todayService.getToday(
      {} as never,
      LOCATION,
      "2026-01-15",
      USER,
      "Europe/Sofia",
    );

    expect(
      checkRepository.findManyActiveOnDemandWithLatestVersion,
    ).toHaveBeenCalledWith({}, LOCATION);
    expect(targetRepository.findActiveItemsByLocation).toHaveBeenCalledWith(
      {},
      LOCATION,
    );
    expect(response.onDemand.checks).toEqual([
      {
        checkId: "00000000-0000-4000-8000-0000000000f8",
        name: "Cooling log",
        checkVersionId: VERSION,
        appliesTo: "per_item",
        resolvedLimits: { temperature: { min: null, max: 5 } },
      },
    ]);
    expect(response.onDemand.items).toEqual([
      {
        targetId: "00000000-0000-4000-8000-0000000000e1",
        targetName: "Kitchen › Walls",
      },
    ]);
    expect(checkRepository.findVersionSummariesByIds).toHaveBeenLastCalledWith(
      {},
      [VERSION],
    );
  });
});
