import {
  RECORDS_PRINT_MAX_ROWS,
  recordsListQuerySchema,
  recordsReportQuerySchema,
  type RecordsListQuery,
  type RecordsReportQuery,
  currentInstant,
  instantToIso,
} from "@haccp/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../../core/db/client.js";
import {
  InternalError,
  ValidationError,
} from "../../core/errors/app-errors.js";
import {
  mergeJournalCounts,
  normalizeRecordsQuery,
  normalizeRecordsReportQuery,
  recordsService,
} from "./records.service.js";
import { checkRepository } from "../checks/check.repository.js";
import {
  recordsRepository,
  type RecordRow,
  type RecordsJournalCountRow,
} from "./records.repository.js";

const LOCATION_ID = "11111111-1111-4111-8111-111111111111";
const ORGANIZATION_ID = "22222222-2222-4222-8222-222222222222";
const TIME_ZONE = "Europe/Sofia";
const CHECK_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CHECK_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TARGET_ID = "33333333-3333-4333-8333-333333333333";
const USER_ID = "55555555-5555-4555-8555-555555555555";
const AREA_ID = "66666666-6666-4666-8666-666666666666";
const COMPONENT_ID = "77777777-7777-4777-8777-777777777777";
const db = {} as Db;

function query(overrides: Record<string, string> = {}): RecordsListQuery {
  return recordsListQuerySchema.parse({
    dateFrom: "2026-08-17",
    dateTo: "2026-08-23",
    ...overrides,
  });
}

function stubRepository() {
  const findPage = vi
    .spyOn(recordsRepository, "findPage")
    .mockResolvedValue([]);
  const countPage = vi
    .spyOn(recordsRepository, "countPage")
    .mockResolvedValue(0);

  const findLinePage = vi
    .spyOn(recordsRepository, "findLinePage")
    .mockResolvedValue([]);
  const countLines = vi
    .spyOn(recordsRepository, "countLines")
    .mockResolvedValue(0);

  return { findPage, countPage, findLinePage, countLines };
}

function listAt(instant: string, input: RecordsListQuery = query()) {
  vi.useFakeTimers();
  vi.setSystemTime(Temporal.Instant.from(instant));

  return recordsService.listRecords(db, {
    locationId: LOCATION_ID,
    organizationId: ORGANIZATION_ID,
    timeZone: TIME_ZONE,
    query: input,
  });
}

beforeEach(() => {
  vi.spyOn(checkRepository, "findVersionSummariesByIds").mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("normalizeRecordsQuery", () => {
  it("defaults omitted paging to page 1 and page size 25", () => {
    expect(normalizeRecordsQuery(query())).toMatchObject({
      page: 1,
      pageSize: 25,
    });
  });

  it("defaults omitted sorting to entryAt ascending", () => {
    expect(normalizeRecordsQuery(query())).toMatchObject({
      sortBy: "entryAt",
      sortOrder: "asc",
    });
  });

  it("keeps an explicit page, size and sort", () => {
    expect(
      normalizeRecordsQuery(
        query({
          page: "3",
          pageSize: "100",
          sortBy: "title",
          sortOrder: "desc",
        }),
      ),
    ).toMatchObject({
      page: 3,
      pageSize: 100,
      sortBy: "title",
      sortOrder: "desc",
    });
  });

  it("carries the parsed filters through unchanged", () => {
    expect(
      normalizeRecordsQuery(
        query({
          category: "temperature",
          state: "voided,submitted",
          result: "fail",
        }),
      ).filters,
    ).toEqual({
      category: ["temperature"],
      state: ["submitted", "voided"],
      result: ["fail"],
      timing: undefined,
      check: undefined,
      target: undefined,
      recordedBy: undefined,
      search: undefined,
      outcome: undefined,
    });
  });

  it("carries the trimmed search and the outcome filter through", () => {
    expect(
      normalizeRecordsQuery(
        query({ search: "  Fridge 1 ", outcome: "missed,attention" }),
      ).filters,
    ).toMatchObject({
      search: "Fridge 1",
      outcome: ["attention", "missed"],
    });
  });

  it("drops a blank search", () => {
    expect(normalizeRecordsQuery(query({ search: "   " })).filters.search).toBe(
      undefined,
    );
  });

  it("rejects an unknown outcome and a search over 100 characters", () => {
    expect(() => query({ outcome: "late" })).toThrow();
    expect(() => query({ search: "x".repeat(101) })).toThrow();
  });

  it("carries the timing filter through", () => {
    expect(
      normalizeRecordsQuery(query({ timing: "late" })).filters,
    ).toMatchObject({ timing: ["late"] });
  });

  it("carries the check, item and person filters through", () => {
    expect(
      normalizeRecordsQuery(
        query({ check: CHECK_A, target: TARGET_ID, recordedBy: USER_ID }),
      ).filters,
    ).toMatchObject({
      check: [CHECK_A],
      target: [TARGET_ID],
      recordedBy: [USER_ID],
    });
  });
});

describe("date-range validation", () => {
  it("accepts a range ending on the organization's local today", () => {
    stubRepository();
    // 22:30 UTC is already the 24th in Sofia (UTC+3 in August).
    return expect(
      listAt("2026-08-23T22:30:00.000Z", query({ dateTo: "2026-08-24" })),
    ).resolves.toBeDefined();
  });

  it("rejects a dateTo that is still tomorrow in the organization's zone", async () => {
    stubRepository();

    await expect(
      listAt("2026-08-23T09:00:00.000Z", query({ dateTo: "2026-08-24" })),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("never reaches the database for a rejected range", async () => {
    const { findLinePage, countLines } = stubRepository();

    await expect(
      listAt("2026-08-23T09:00:00.000Z", query({ dateTo: "2026-08-24" })),
    ).rejects.toBeInstanceOf(ValidationError);

    expect(findLinePage).not.toHaveBeenCalled();
    expect(countLines).not.toHaveBeenCalled();
  });

  it("accepts a multi-month historical span", async () => {
    stubRepository();

    await expect(
      listAt(
        "2026-08-23T09:00:00.000Z",
        query({ dateFrom: "2026-05-01", dateTo: "2026-08-23" }),
      ),
    ).resolves.toMatchObject({ items: [], total: 0 });
  });

  it("fails loudly on an unusable organization timezone", async () => {
    stubRepository();

    await expect(
      recordsService.listRecords(db, {
        locationId: LOCATION_ID,
        organizationId: ORGANIZATION_ID,
        timeZone: "Mars/Olympus",
        query: query(),
      }),
    ).rejects.toBeInstanceOf(InternalError);
  });
});

describe("repository dispatch", () => {
  it("converts a one-based page into a limit and offset", async () => {
    const { findLinePage } = stubRepository();

    await listAt(
      "2026-08-23T09:00:00.000Z",
      query({ page: "3", pageSize: "25" }),
    );

    expect(findLinePage.mock.calls[0][1]).toMatchObject({
      limit: 25,
      offset: 50,
    });
  });

  it("pages and counts by line, leaving the per-record queries to the report", async () => {
    const { findPage, countPage, findLinePage, countLines } = stubRepository();

    await listAt("2026-08-23T09:00:00.000Z");

    expect(findLinePage).toHaveBeenCalledTimes(1);
    expect(countLines).toHaveBeenCalledTimes(1);
    expect(findPage).not.toHaveBeenCalled();
    expect(countPage).not.toHaveBeenCalled();
  });

  it("asks for offset zero on page one", async () => {
    const { findLinePage } = stubRepository();

    await listAt("2026-08-23T09:00:00.000Z");

    expect(findLinePage.mock.calls[0][1]).toMatchObject({
      limit: 25,
      offset: 0,
    });
  });

  it("gives the page and the count the same captured now", async () => {
    const { findLinePage, countLines } = stubRepository();

    await listAt("2026-08-23T09:00:00.000Z");

    expect(findLinePage.mock.calls[0][1].now).toEqual(
      countLines.mock.calls[0][1].now,
    );
    expect(instantToIso(findLinePage.mock.calls[0][1].now)).toBe(
      "2026-08-23T09:00:00.000Z",
    );
  });

  it("scopes the page query and the count to the location and its organization", async () => {
    const { findLinePage, countLines } = stubRepository();

    await listAt("2026-08-23T09:00:00.000Z");

    for (const call of [findLinePage.mock.calls[0], countLines.mock.calls[0]]) {
      expect(call[1]).toMatchObject({
        locationId: LOCATION_ID,
        organizationId: ORGANIZATION_ID,
        dateFrom: "2026-08-17",
        dateTo: "2026-08-23",
      });
    }
  });

  it("applies the same optional filters to the page and the count", async () => {
    const { findLinePage, countLines } = stubRepository();

    await listAt(
      "2026-08-23T09:00:00.000Z",
      query({ category: "temperature", state: "submitted" }),
    );

    const filters = { category: ["temperature"], state: ["submitted"] };
    expect(findLinePage.mock.calls[0][1].filters).toMatchObject(filters);
    expect(countLines.mock.calls[0][1].filters).toMatchObject(filters);
  });

  it("reads the total from the counting query", async () => {
    vi.spyOn(recordsRepository, "findLinePage").mockResolvedValue([]);
    vi.spyOn(recordsRepository, "countLines").mockResolvedValue(18);

    await expect(listAt("2026-08-23T09:00:00.000Z")).resolves.toMatchObject({
      total: 18,
    });
  });

  it("returns an empty page beyond the last one without changing the total", async () => {
    vi.spyOn(recordsRepository, "findLinePage").mockResolvedValue([]);
    vi.spyOn(recordsRepository, "countLines").mockResolvedValue(18);

    await expect(
      listAt("2026-08-23T09:00:00.000Z", query({ page: "9", pageSize: "25" })),
    ).resolves.toEqual({ items: [], total: 18, checkVersions: {} });
  });

  it("loads what was done about the page's failing records in one query", async () => {
    const recordId = "99999999-9999-4999-8999-999999999999";
    const failing: RecordRow = {
      ...row("00000000-0000-4000-8000-000000000002"),
      recordId,
      recordCreatedAt: Temporal.Instant.from("2026-08-23T05:00:00.000Z"),
      recordedAt: Temporal.Instant.from("2026-08-23T05:00:00.000Z"),
      recordResult: "fail",
      values: {},
    };
    vi.spyOn(recordsRepository, "findLinePage").mockResolvedValue([
      row("00000000-0000-4000-8000-000000000001"),
      failing,
    ]);
    vi.spyOn(recordsRepository, "countLines").mockResolvedValue(2);
    const findCorrectives = vi
      .spyOn(recordsRepository, "findCorrectivesByRecordIds")
      .mockResolvedValue([
        {
          checkRecordId: recordId,
          note: "Door was open",
          answerId: "a_moved",
          label: "Moved product",
        },
      ]);

    const page = await listAt("2026-08-23T09:00:00.000Z");

    expect(findCorrectives).toHaveBeenCalledTimes(1);
    expect(findCorrectives).toHaveBeenCalledWith(db, [recordId]);
    expect(page.items.map((item) => item.record?.corrective ?? null)).toEqual([
      null,
      {
        answers: [{ id: "a_moved", label: "Moved product" }],
        note: "Door was open",
      },
    ]);
  });

  it("does not look for correctives when nothing on the page fails", async () => {
    vi.spyOn(recordsRepository, "findLinePage").mockResolvedValue(rows(3));
    vi.spyOn(recordsRepository, "countLines").mockResolvedValue(3);
    const findCorrectives = vi.spyOn(
      recordsRepository,
      "findCorrectivesByRecordIds",
    );

    await listAt("2026-08-23T09:00:00.000Z");

    expect(findCorrectives).not.toHaveBeenCalled();
  });
});

function reportQuery(
  overrides: Record<string, string> = {},
): RecordsReportQuery {
  return recordsReportQuerySchema.parse({
    dateFrom: "2026-08-17",
    dateTo: "2026-08-23",
    ...overrides,
  });
}

function row(occurrenceId: string): RecordRow {
  return {
    rowId: occurrenceId,
    occurrenceId,
    checkScheduleId: "33333333-3333-4333-8333-333333333333",
    entryDate: "2026-08-23",
    entryTime: "08:00",
    availableAt: Temporal.Instant.from("2026-08-23T00:00:00.000Z"),
    dueAt: Temporal.Instant.from("2026-08-23T05:00:00.000Z"),
    title: "Morning fridge check",
    checkVersionId: "44444444-4444-4444-8444-444444444444",
    category: "temperature",
    targetId: null,
    targetName: null,
    targetKind: "equipment",
    targetAreaId: null,
    targetAreaName: null,
    resolvedLimits: {},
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
  };
}

function rows(count: number): RecordRow[] {
  return Array.from({ length: count }, (_, index) =>
    row(`00000000-0000-4000-8000-${String(index).padStart(12, "0")}`),
  );
}

/** The report path opens a transaction, so the bare `{} as Db` stub is not enough. */
function transactionalDb() {
  const transaction = vi.fn(
    async (
      callback: (tx: unknown) => Promise<unknown>,
      config?: Record<string, string>,
    ) => {
      void config;
      return callback(db);
    },
  );

  return { db: { transaction } as unknown as Db, transaction };
}

function reportAt(instant: string, input: RecordsReportQuery = reportQuery()) {
  vi.useFakeTimers();
  vi.setSystemTime(Temporal.Instant.from(instant));

  const fake = transactionalDb();

  return {
    ...fake,
    result: recordsService.getRecordsReport(fake.db, {
      locationId: LOCATION_ID,
      organizationId: ORGANIZATION_ID,
      timeZone: TIME_ZONE,
      query: input,
    }),
  };
}

describe("normalizeRecordsReportQuery", () => {
  it("pins the report to the canonical chronological order and the whole dataset", () => {
    expect(normalizeRecordsReportQuery(reportQuery())).toEqual({
      dateFrom: "2026-08-17",
      dateTo: "2026-08-23",
      sortBy: "entryAt",
      sortOrder: "asc",
      offset: 0,
      filters: {
        category: undefined,
        state: undefined,
        result: undefined,
        timing: undefined,
        check: undefined,
        target: undefined,
        recordedBy: undefined,
        exclude: undefined,
      },
    });
  });

  it("carries the timing filter and the excluded items through", () => {
    expect(
      normalizeRecordsReportQuery(
        reportQuery({
          timing: "late",
          exclude: `${CHECK_B}:${TARGET_ID},${CHECK_A}:${TARGET_ID}`,
        }),
      ).filters,
    ).toMatchObject({
      timing: ["late"],
      exclude: [
        { checkId: CHECK_A, targetId: TARGET_ID },
        { checkId: CHECK_B, targetId: TARGET_ID },
      ],
    });
  });

  it("carries the optional filters through unchanged", () => {
    expect(
      normalizeRecordsReportQuery(reportQuery({ state: "open,missed" }))
        .filters,
    ).toMatchObject({ state: ["missed", "open"] });
  });

  it("rejects the grid's search and outcome filters", () => {
    expect(() => reportQuery({ search: "Fridge" })).toThrow();
    expect(() => reportQuery({ outcome: "missed" })).toThrow();
  });
});

describe("getRecordsReport", () => {
  it("reads the count and the rows from one repeatable-read snapshot", async () => {
    const { findPage, countPage } = stubRepository();
    const { result, transaction } = reportAt("2026-08-23T09:00:00.000Z");

    await result;

    expect(transaction.mock.calls[0][1]).toEqual({
      isolationLevel: "repeatable read",
      accessMode: "read only",
    });
    expect(countPage).toHaveBeenCalledTimes(1);
    expect(findPage).toHaveBeenCalledTimes(1);
  });

  it("uses one captured now for the count, the read and generatedAt", async () => {
    const { findPage, countPage } = stubRepository();
    const { result } = reportAt("2026-08-23T09:00:00.000Z");

    await expect(result).resolves.toMatchObject({
      generatedAt: "2026-08-23T09:00:00.000Z",
    });
    expect(findPage.mock.calls[0][1].now).toEqual(
      countPage.mock.calls[0][1].now,
    );
  });

  it("asks for the whole dataset in canonical order", async () => {
    const { findPage } = stubRepository();
    const { result } = reportAt("2026-08-23T09:00:00.000Z");

    await result;

    expect(findPage.mock.calls[0][1]).toMatchObject({
      sortBy: "entryAt",
      sortOrder: "asc",
      offset: 0,
      limit: RECORDS_PRINT_MAX_ROWS + 1,
    });
  });

  it("returns a valid zero-record report", async () => {
    stubRepository();
    const { result } = reportAt("2026-08-23T09:00:00.000Z");

    await expect(result).resolves.toMatchObject({
      status: "ok",
      total: 0,
      items: [],
    });
  });

  it("accepts a result at the row limit", async () => {
    vi.spyOn(recordsRepository, "countPage").mockResolvedValue(
      RECORDS_PRINT_MAX_ROWS,
    );
    vi.spyOn(recordsRepository, "findPage").mockResolvedValue(
      rows(RECORDS_PRINT_MAX_ROWS),
    );

    const { result } = reportAt("2026-08-23T09:00:00.000Z");
    const report = await result;

    expect(report.status).toBe("ok");
    expect(report).toMatchObject({ total: RECORDS_PRINT_MAX_ROWS });
  });

  it("rejects one row past the limit before materializing any rows", async () => {
    const { findPage } = stubRepository();
    vi.spyOn(recordsRepository, "countPage").mockResolvedValue(
      RECORDS_PRINT_MAX_ROWS + 1,
    );

    const { result } = reportAt("2026-08-23T09:00:00.000Z");

    await expect(result).resolves.toEqual({
      status: "too_large",
      generatedAt: "2026-08-23T09:00:00.000Z",
      total: RECORDS_PRINT_MAX_ROWS + 1,
      limit: RECORDS_PRINT_MAX_ROWS,
    });
    expect(findPage).not.toHaveBeenCalled();
  });

  it("fails the whole report when the read does not match the snapshot total", async () => {
    vi.spyOn(recordsRepository, "countPage").mockResolvedValue(3);
    vi.spyOn(recordsRepository, "findPage").mockResolvedValue(rows(2));

    await expect(
      reportAt("2026-08-23T09:00:00.000Z").result,
    ).rejects.toBeInstanceOf(InternalError);
  });

  it("fails the whole report when a row appears twice", async () => {
    const duplicate = row("44444444-4444-4444-8444-444444444444");
    vi.spyOn(recordsRepository, "countPage").mockResolvedValue(2);
    vi.spyOn(recordsRepository, "findPage").mockResolvedValue([
      duplicate,
      duplicate,
    ]);

    await expect(
      reportAt("2026-08-23T09:00:00.000Z").result,
    ).rejects.toBeInstanceOf(InternalError);
  });

  it("rejects a range ending after the organization's current date", async () => {
    stubRepository();

    await expect(
      reportAt(
        "2026-08-22T21:30:00.000Z",
        reportQuery({ dateTo: "2026-08-23" }),
      ).result,
    ).resolves.toMatchObject({ status: "ok" });

    await expect(
      reportAt(
        "2026-08-22T20:30:00.000Z",
        reportQuery({ dateTo: "2026-08-23" }),
      ).result,
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("imposes no date-span limit on a retained historical range", async () => {
    stubRepository();

    await expect(
      reportAt(
        "2026-08-23T09:00:00.000Z",
        reportQuery({ dateFrom: "2025-08-23", dateTo: "2026-08-23" }),
      ).result,
    ).resolves.toMatchObject({ status: "ok" });
  });
});

function journalRow(
  overrides: Partial<RecordsJournalCountRow> = {},
): RecordsJournalCountRow {
  return {
    checkId: CHECK_A,
    checkName: "Fridges",
    targetId: null,
    targetName: null,
    targetKind: null,
    areaName: null,
    total: 1,
    ...overrides,
  };
}

describe("mergeJournalCounts", () => {
  it("sums a check and an item counted by both branches and drops empty groups", () => {
    expect(
      mergeJournalCounts([
        journalRow({
          checkId: CHECK_B,
          checkName: "Fridges",
          targetId: TARGET_ID,
          targetName: "Fridge 1",
          targetKind: "equipment",
          total: 3,
        }),
        journalRow({ checkId: CHECK_A, checkName: "Cleaning", total: 0 }),
        journalRow({
          checkId: CHECK_B,
          checkName: "Fridges",
          targetId: TARGET_ID,
          targetName: "Fridge 1",
          targetKind: "equipment",
          total: 2,
        }),
      ]),
    ).toEqual([
      {
        checkId: CHECK_B,
        name: "Fridges",
        total: 5,
        targets: [
          {
            targetId: TARGET_ID,
            name: "Fridge 1",
            kind: "equipment",
            areaName: null,
            total: 5,
          },
        ],
      },
    ]);
  });

  it("counts rows with no item in the check's total but lists no item for them", () => {
    expect(
      mergeJournalCounts([
        journalRow({ total: 4 }),
        journalRow({
          targetId: TARGET_ID,
          targetName: "Fridge 1",
          targetKind: "equipment",
          total: 2,
        }),
      ]),
    ).toEqual([
      expect.objectContaining({
        total: 6,
        targets: [expect.objectContaining({ targetId: TARGET_ID, total: 2 })],
      }),
    ]);

    expect(mergeJournalCounts([journalRow({ total: 3 })])).toEqual([
      { checkId: CHECK_A, name: "Fridges", total: 3, targets: [] },
    ]);
  });

  it("orders items by area then name, an area ahead of its own components", () => {
    const [journal] = mergeJournalCounts([
      journalRow({
        targetId: COMPONENT_ID,
        targetName: "Walls",
        targetKind: "component",
        areaName: "Cold room",
      }),
      journalRow({
        targetId: TARGET_ID,
        targetName: "Display fridge",
        targetKind: "equipment",
      }),
      journalRow({
        targetId: USER_ID,
        targetName: "Floor",
        targetKind: "component",
        areaName: "Cold room",
      }),
      journalRow({
        targetId: AREA_ID,
        targetName: "Cold room",
        targetKind: "area",
      }),
    ]);

    expect(
      journal.targets.map((target) => [target.areaName, target.name]),
    ).toEqual([
      [null, "Cold room"],
      ["Cold room", "Floor"],
      ["Cold room", "Walls"],
      [null, "Display fridge"],
    ]);
  });

  it("orders checks by name, then id, so equal names stay stable", () => {
    expect(
      mergeJournalCounts([
        journalRow({ checkId: CHECK_B, checkName: "Fridges" }),
        journalRow({ checkId: CHECK_A, checkName: "Fridges" }),
        journalRow({ checkId: TARGET_ID, checkName: "Cleaning" }),
      ]).map((journal) => [journal.name, journal.checkId]),
    ).toEqual([
      ["Cleaning", TARGET_ID],
      ["Fridges", CHECK_A],
      ["Fridges", CHECK_B],
    ]);
  });
});

describe("listJournals", () => {
  it("counts under the same filters and captured scope as the report", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-23T09:00:00.000Z"));
    const countByCheckAndTarget = vi
      .spyOn(recordsRepository, "countByCheckAndTarget")
      .mockResolvedValue([journalRow({ total: 4 })]);

    const result = await recordsService.listJournals(db, {
      locationId: LOCATION_ID,
      organizationId: ORGANIZATION_ID,
      timeZone: TIME_ZONE,
      query: reportQuery({
        state: "missed",
        recordedBy: USER_ID,
        timing: "late",
      }),
    });

    expect(result).toEqual({
      items: [{ checkId: CHECK_A, name: "Fridges", total: 4, targets: [] }],
    });
    expect(countByCheckAndTarget.mock.calls[0][1]).toMatchObject({
      locationId: LOCATION_ID,
      organizationId: ORGANIZATION_ID,
      now: Temporal.Instant.from("2026-08-23T09:00:00.000Z"),
      filters: { state: ["missed"], recordedBy: [USER_ID], timing: ["late"] },
    });
  });

  it("ignores excluded items, so the print dialog can still offer them", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-23T09:00:00.000Z"));
    const countByCheckAndTarget = vi
      .spyOn(recordsRepository, "countByCheckAndTarget")
      .mockResolvedValue([]);

    await recordsService.listJournals(db, {
      locationId: LOCATION_ID,
      organizationId: ORGANIZATION_ID,
      timeZone: TIME_ZONE,
      query: reportQuery({ exclude: `${CHECK_A}:${TARGET_ID}` }),
    });

    expect(countByCheckAndTarget.mock.calls[0][1].filters).not.toHaveProperty(
      "exclude",
    );
  });

  it("rejects a range ending after the organization's current date", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Temporal.Instant.from("2026-08-23T09:00:00.000Z"));
    const countByCheckAndTarget = vi.spyOn(
      recordsRepository,
      "countByCheckAndTarget",
    );

    await expect(
      recordsService.listJournals(db, {
        locationId: LOCATION_ID,
        organizationId: ORGANIZATION_ID,
        timeZone: TIME_ZONE,
        query: reportQuery({ dateTo: "2026-08-25" }),
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(countByCheckAndTarget).not.toHaveBeenCalled();
  });
});

describe("getFilterOptions", () => {
  it("flags archived options and sorts items by their label", async () => {
    vi.spyOn(recordsRepository, "findChecksUsedAtLocation").mockResolvedValue([
      { id: CHECK_A, name: "Fridges", archivedAt: currentInstant() },
    ]);
    vi.spyOn(recordsRepository, "findTargetsOfLocation").mockResolvedValue([
      { id: TARGET_ID, name: "Kitchen › Walls", archivedAt: null },
      { id: CHECK_B, name: "Fridge 1", archivedAt: null },
    ]);
    vi.spyOn(recordsRepository, "findRecordersAtLocation").mockResolvedValue([
      { id: USER_ID, firstName: "Maria", lastName: "Ivanova" },
    ]);

    expect(await recordsService.getFilterOptions(db, LOCATION_ID)).toEqual({
      checks: [{ id: CHECK_A, name: "Fridges", archived: true }],
      targets: [
        { id: CHECK_B, name: "Fridge 1", archived: false },
        { id: TARGET_ID, name: "Kitchen › Walls", archived: false },
      ],
      people: [{ id: USER_ID, firstName: "Maria", lastName: "Ivanova" }],
    });
  });
});
