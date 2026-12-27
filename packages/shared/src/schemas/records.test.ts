import { describe, expect, it } from "vitest";
import { addCalendarDays } from "../lib/calendar-date.js";
import {
  defaultRecordsDateRange,
  deriveRecordDisplayState,
  deriveRecordEntryState,
  deriveRecordResult,
  deriveRecordTiming,
  isRecordEligible,
  RECORDS_DEFAULT_RANGE_DAYS,
  RECORDS_DEFAULT_SORT,
  RECORDS_ID_FILTER_MAX,
  RECORDS_PRINT_MAX_ROWS,
  RECORDS_REPORT_LAYOUT,
  RECORDS_REPORT_STATUS,
  RECORDS_RESULT_FILTER_VALUES,
  RECORDS_SORT_FIELDS,
  RECORDS_STATE_FILTER_VALUES,
  RECORDS_CATEGORY_FILTER_VALUES,
  recordItemSchema,
  recordsListQuerySchema,
  recordsListResponseSchema,
  recordsReportQuerySchema,
  recordsReportResponseSchema,
  recordsReportSearchParamsSchema,
  recordsJournalsResponseSchema,
  serializeRecordsExclude,
  validateRecordsDateRange,
} from "./records.js";
import { currentInstant } from "../lib/instant.js";

const DATE_FROM = "2026-08-17";
const DATE_TO = "2026-08-23";
const TODAY = "2026-08-23";

const OCCURRENCE_ID = "11111111-1111-4111-8111-111111111111";
const SCHEDULE_ID = "22222222-2222-4222-8222-222222222222";
const TARGET_ID = "33333333-3333-4333-8333-333333333333";
const CHECK_VERSION_ID = "77777777-7777-4777-8777-777777777777";
const RECORD_ID = "44444444-4444-4444-8444-444444444444";
const USER_ID = "55555555-5555-4555-8555-555555555555";
const AREA_ID = "66666666-6666-4666-8666-666666666666";

function parse(query: Record<string, string>) {
  return recordsListQuerySchema.safeParse({
    dateFrom: DATE_FROM,
    dateTo: DATE_TO,
    ...query,
  });
}

function item(overrides: Record<string, unknown> = {}) {
  return {
    id: RECORD_ID,
    kind: "scheduled",
    occurrenceId: OCCURRENCE_ID,
    checkScheduleId: SCHEDULE_ID,
    entryDate: DATE_TO,
    entryTime: "08:00",
    availableAt: "2026-08-23T00:00:00.000Z",
    dueAt: "2026-08-23T05:00:00.000Z",
    title: "Morning fridge check",
    checkVersionId: CHECK_VERSION_ID,
    category: "temperature",
    targetId: TARGET_ID,
    targetName: "Fridge 1",
    targetKind: "equipment",
    area: null,
    resolvedLimits: { temperature: { min: 0, max: 5 } },
    roomKey: null,
    displayState: "submitted",
    recordState: "submitted",
    timing: "on_time",
    result: "pass",
    record: {
      recordId: RECORD_ID,
      createdAt: "2026-08-23T04:50:00.000Z",
      createdBy: { id: USER_ID, firstName: "Ada", lastName: "Admin" },
      recordedAt: "2026-08-23T04:55:00.000Z",
      recordedBy: { id: USER_ID, firstName: "Ada", lastName: "Admin" },
      voidedAt: null,
      voidedBy: null,
      values: {
        temperature: {
          type: "measurement",
          value: 3.5,
          unit: "celsius",
          min: 0,
          max: 5,
          fails: false,
        },
      },
      corrective: null,
    },
    ...overrides,
  };
}

describe("records constants", () => {
  it("pins the sort allowlist, filter values and default range", () => {
    expect(RECORDS_SORT_FIELDS).toEqual(["entryAt", "title"]);
    expect(RECORDS_DEFAULT_SORT).toEqual({
      sortBy: "entryAt",
      sortOrder: "asc",
    });
    expect(RECORDS_CATEGORY_FILTER_VALUES).toEqual([
      "temperature",
      "cleaning",
      "hygiene",
      "pest_control",
      "goods_in",
    ]);
    expect(RECORDS_STATE_FILTER_VALUES).toEqual([
      "submitted",
      "missed",
      "voided",
      "open",
    ]);
    expect(RECORDS_RESULT_FILTER_VALUES).toEqual([
      "pass",
      "fail",
      "not_evaluated",
    ]);
    expect(RECORDS_DEFAULT_RANGE_DAYS).toBe(7);
  });

  it("has no pending state to filter by — upcoming work is not a record", () => {
    expect(RECORDS_STATE_FILTER_VALUES).not.toContain("pending");
    expect(parse({ state: "pending" }).success).toBe(false);
  });
});

describe("recordsListQuerySchema date range", () => {
  it("requires both dates", () => {
    expect(recordsListQuerySchema.safeParse({}).success).toBe(false);
    expect(
      recordsListQuerySchema.safeParse({ dateFrom: DATE_FROM }).success,
    ).toBe(false);
    expect(recordsListQuerySchema.safeParse({ dateTo: DATE_TO }).success).toBe(
      false,
    );
  });

  it("rejects dateFrom after dateTo", () => {
    expect(
      recordsListQuerySchema.safeParse({
        dateFrom: "2026-08-24",
        dateTo: "2026-08-23",
      }).success,
    ).toBe(false);
  });

  it("accepts a single-day range", () => {
    expect(
      recordsListQuerySchema.safeParse({
        dateFrom: DATE_TO,
        dateTo: DATE_TO,
      }).success,
    ).toBe(true);
  });

  it.each(["2026-8-17", "17-08-2026", "2026-08-17T00:00:00Z", "2026-02-30"])(
    "rejects %o as a calendar date",
    (dateFrom) => {
      expect(
        recordsListQuerySchema.safeParse({ dateFrom, dateTo: DATE_TO }).success,
      ).toBe(false);
    },
  );

  it.each([60, 90, 365, 400])(
    "imposes no maximum span — %i days is a valid historical range",
    (days) => {
      expect(
        recordsListQuerySchema.safeParse({
          dateFrom: addCalendarDays(DATE_TO, -days),
          dateTo: DATE_TO,
        }).success,
      ).toBe(true);
    },
  );
});

describe("recordsListQuerySchema grid fields", () => {
  it("leaves paging and sorting for the service to normalize", () => {
    expect(parse({}).data).toMatchObject({
      dateFrom: DATE_FROM,
      dateTo: DATE_TO,
      sortOrder: "asc",
    });
    expect(parse({}).data?.page).toBeUndefined();
    expect(parse({}).data?.pageSize).toBeUndefined();
  });

  it("requires page and pageSize together", () => {
    expect(parse({ page: "2" }).success).toBe(false);
    expect(parse({ pageSize: "25" }).success).toBe(false);
    expect(parse({ page: "2", pageSize: "25" }).success).toBe(true);
  });

  it("caps the page size at 100", () => {
    expect(parse({ page: "1", pageSize: "100" }).success).toBe(true);
    expect(parse({ page: "1", pageSize: "101" }).success).toBe(false);
  });

  it("accepts only the allowlisted sort fields and directions", () => {
    for (const sortBy of RECORDS_SORT_FIELDS) {
      expect(parse({ sortBy, sortOrder: "asc" }).success).toBe(true);
      expect(parse({ sortBy, sortOrder: "desc" }).success).toBe(true);
    }

    expect(parse({ sortBy: "status" }).success).toBe(false);
    expect(parse({ sortBy: "title; drop table" }).success).toBe(false);
    expect(parse({ sortBy: "title", sortOrder: "sideways" }).success).toBe(
      false,
    );
  });

  it("accepts search but rejects any unknown parameter", () => {
    expect(parse({ search: "fridge" }).success).toBe(true);
    expect(parse({ q: "fridge" }).success).toBe(false);
    expect(parse({ locationId: OCCURRENCE_ID }).success).toBe(false);
  });
});

describe("recordsListQuerySchema filters", () => {
  it("parses comma-separated values, trimming, deduplicating and sorting", () => {
    expect(
      parse({ state: " voided , submitted ,submitted" }).data?.state,
    ).toEqual(["submitted", "voided"]);
  });

  it("treats an omitted or empty filter as absent", () => {
    expect(parse({}).data?.category).toBeUndefined();
    expect(parse({ category: "" }).data?.category).toBeUndefined();
    expect(parse({ category: " , " }).data?.category).toBeUndefined();
  });

  it("rejects a value outside the allowlist", () => {
    expect(parse({ category: "temperature,delivery" }).success).toBe(false);
    expect(parse({ result: "unknown" }).success).toBe(false);
    expect(parse({ state: "Submitted" }).success).toBe(false);
  });

  it("accepts voided combined with fail", () => {
    expect(parse({ state: "voided", result: "fail" }).data).toMatchObject({
      state: ["voided"],
      result: ["fail"],
    });
  });

  it.each(["check", "target", "recordedBy"])(
    "parses %s as a deduplicated, sorted id list",
    (key) => {
      expect(
        parse({ [key]: `${USER_ID}, ${TARGET_ID},${USER_ID}` }).data?.[
          key as "check"
        ],
      ).toEqual([TARGET_ID, USER_ID].sort());
      expect(parse({ [key]: "" }).data?.[key as "check"]).toBeUndefined();
    },
  );

  it.each(["check", "target", "recordedBy"])(
    "rejects a %s value that is not a uuid",
    (key) => {
      expect(parse({ [key]: "fridge-1" }).success).toBe(false);
    },
  );

  it("caps an id filter at the menu's size", () => {
    const ids = Array.from(
      { length: RECORDS_ID_FILTER_MAX + 1 },
      (_, index) =>
        `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    );

    expect(parse({ target: ids.slice(0, -1).join(",") }).success).toBe(true);
    expect(parse({ target: ids.join(",") }).success).toBe(false);
  });
});

describe("validateRecordsDateRange", () => {
  it("accepts a historical range ending today", () => {
    expect(
      validateRecordsDateRange({
        dateFrom: DATE_FROM,
        dateTo: DATE_TO,
        today: TODAY,
      }),
    ).toBeNull();
  });

  it("rejects a dateTo after organization-local today", () => {
    expect(
      validateRecordsDateRange({
        dateFrom: TODAY,
        dateTo: addCalendarDays(TODAY, 1),
        today: TODAY,
      }),
    ).toBe("future");
  });

  it("rejects a reversed range", () => {
    expect(
      validateRecordsDateRange({
        dateFrom: DATE_TO,
        dateTo: DATE_FROM,
        today: TODAY,
      }),
    ).toBe("order");
  });

  it("rejects malformed and non-existent dates", () => {
    expect(
      validateRecordsDateRange({
        dateFrom: "2026-8-1",
        dateTo: DATE_TO,
        today: TODAY,
      }),
    ).toBe("invalid");
    expect(
      validateRecordsDateRange({
        dateFrom: "2026-02-30",
        dateTo: DATE_TO,
        today: TODAY,
      }),
    ).toBe("invalid");
  });

  it.each([60, 90, 365])("accepts a %i-day historical span", (days) => {
    expect(
      validateRecordsDateRange({
        dateFrom: addCalendarDays(TODAY, -days),
        dateTo: TODAY,
        today: TODAY,
      }),
    ).toBeNull();
  });

  it("accepts a range that predates any data", () => {
    expect(
      validateRecordsDateRange({
        dateFrom: "2019-01-01",
        dateTo: "2019-01-31",
        today: TODAY,
      }),
    ).toBeNull();
  });
});

describe("defaultRecordsDateRange", () => {
  it("covers the last seven inclusive calendar dates", () => {
    expect(defaultRecordsDateRange(TODAY)).toEqual({
      dateFrom: "2026-08-17",
      dateTo: "2026-08-23",
    });
  });

  it("crosses month, year and leap-day boundaries", () => {
    expect(defaultRecordsDateRange("2026-03-03")).toEqual({
      dateFrom: "2026-02-25",
      dateTo: "2026-03-03",
    });
    expect(defaultRecordsDateRange("2026-01-03")).toEqual({
      dateFrom: "2025-12-28",
      dateTo: "2026-01-03",
    });
    expect(defaultRecordsDateRange("2028-03-02")).toEqual({
      dateFrom: "2028-02-25",
      dateTo: "2028-03-02",
    });
  });
});

describe("recordsListResponseSchema", () => {
  // Generic page-shape rules (total bounds, tolerance for unknown fields, ...)
  // are covered once by createGridPageSchema's own tests in grid.test.ts.
  it("parses a page of record items", () => {
    const parsed = recordsListResponseSchema.parse({
      items: [item()],
      total: 18,
      checkVersions: {},
    });

    expect(parsed.total).toBe(18);
    expect(parsed.items).toHaveLength(1);
  });
});

describe("recordItemSchema", () => {
  it("accepts a missed row with no record", () => {
    expect(
      recordItemSchema.parse(
        item({
          displayState: "missed",
          recordState: "none",
          timing: "not_submitted",
          result: "not_evaluated",
          record: null,
        }),
      ).record,
    ).toBeNull();
  });

  it("carries a component's own name, its kind and the room it was checked in", () => {
    const area = { id: AREA_ID, name: "Cutting room" };
    const parsed = recordItemSchema.parse(
      item({ targetName: "Walls", targetKind: "component", area }),
    );
    expect(parsed).toMatchObject({
      targetName: "Walls",
      targetKind: "component",
      area,
    });
  });

  it("carries what was done about a failure answer by answer, never as one string", () => {
    const corrective = {
      answers: [{ id: "a_moved", label: "Moved product" }],
      note: "Door was open",
    };
    const base = item();
    const parsed = recordItemSchema.parse({
      ...base,
      record: { ...base.record, corrective },
    });
    expect(parsed.record?.corrective).toEqual(corrective);

    expect(
      recordItemSchema.safeParse({
        ...base,
        record: { ...base.record, corrective: undefined },
      }).success,
    ).toBe(false);
  });

  it("rejects a row that does not say what kind of item it checks", () => {
    expect(
      recordItemSchema.safeParse(item({ targetKind: undefined })).success,
    ).toBe(false);
  });

  it("rejects a row that does not say whether it has a room", () => {
    expect(recordItemSchema.safeParse(item({ area: undefined })).success).toBe(
      false,
    );
  });

  it("accepts a row with no target and no measurement limits", () => {
    expect(
      recordItemSchema.safeParse(
        item({
          category: "cleaning",
          targetId: null,
          targetName: null,
          resolvedLimits: {},
          result: "not_evaluated",
          record: null,
          displayState: "missed",
          recordState: "none",
          timing: "not_submitted",
        }),
      ).success,
    ).toBe(true);
  });

  it("rejects a pending display state", () => {
    expect(
      recordItemSchema.safeParse(item({ displayState: "pending" })).success,
    ).toBe(false);
  });

  it("accepts an opened no-deadline row with a null dueAt", () => {
    const parsed = recordItemSchema.parse(
      item({
        dueAt: null,
        displayState: "open",
        recordState: "none",
        timing: "not_submitted",
        result: "not_evaluated",
        record: null,
      }),
    );

    expect(parsed.dueAt).toBeNull();
    expect(parsed.displayState).toBe("open");
  });

  it("accepts an on-demand row with no occurrence or opening time", () => {
    const parsed = recordItemSchema.parse(
      item({
        kind: "on_demand",
        occurrenceId: null,
        availableAt: null,
        dueAt: null,
        timing: "no_deadline",
      }),
    );

    expect(parsed.kind).toBe("on_demand");
    expect(parsed.occurrenceId).toBeNull();
  });

  it("carries a room key, or null for a row on its own", () => {
    expect(recordItemSchema.parse(item()).roomKey).toBeNull();
    expect(
      recordItemSchema.parse({ ...item(), roomKey: "2026-08-23|08:00|t|a" })
        .roomKey,
    ).toBe("2026-08-23|08:00|t|a");
    expect(
      recordItemSchema.safeParse({ ...item(), roomKey: undefined }).success,
    ).toBe(false);
  });

  it("has no last-edit or void-reason metadata M0 does not store", () => {
    const parsed = recordItemSchema.parse(item());

    expect(parsed.record).not.toHaveProperty("lastEditedAt");
    expect(parsed.record).not.toHaveProperty("lastEditedBy");
    expect(parsed.record).not.toHaveProperty("voidReason");
  });
});

describe("record eligibility", () => {
  const availableAt = Temporal.Instant.from("2026-08-23T00:00:00.000Z");
  const dueAt = Temporal.Instant.from("2026-08-23T05:00:00.000Z");
  const before = Temporal.Instant.from("2026-08-23T04:00:00.000Z");
  const after = Temporal.Instant.from("2026-08-23T06:00:00.000Z");

  it("includes a submitted record immediately, even before its due time", () => {
    expect(
      isRecordEligible({ hasRecord: true, availableAt, dueAt, now: before }),
    ).toBe(true);
  });

  it("includes a retained voided record immediately", () => {
    expect(
      isRecordEligible({ hasRecord: true, availableAt, dueAt, now: before }),
    ).toBe(true);
  });

  it("includes an unrecorded occurrence with a finite deadline only once it is due", () => {
    expect(
      isRecordEligible({ hasRecord: false, availableAt, dueAt, now: before }),
    ).toBe(false);
    expect(
      isRecordEligible({ hasRecord: false, availableAt, dueAt, now: dueAt }),
    ).toBe(true);
    expect(
      isRecordEligible({ hasRecord: false, availableAt, dueAt, now: after }),
    ).toBe(true);
  });

  it("excludes a finite, unrecorded occurrence before its deadline even once it has opened", () => {
    expect(
      isRecordEligible({
        hasRecord: false,
        availableAt,
        dueAt,
        now: availableAt.add({ milliseconds: 60_000 }),
      }),
    ).toBe(false);
  });

  it("includes an unrecorded no-deadline occurrence once it opens, not before", () => {
    expect(
      isRecordEligible({
        hasRecord: false,
        availableAt,
        dueAt: null,
        now: availableAt.subtract({ milliseconds: 60_000 }),
      }),
    ).toBe(false);
    expect(
      isRecordEligible({
        hasRecord: false,
        availableAt,
        dueAt: null,
        now: availableAt,
      }),
    ).toBe(true);
    expect(
      isRecordEligible({
        hasRecord: false,
        availableAt,
        dueAt: null,
        now: availableAt.add({ milliseconds: 60_000 }),
      }),
    ).toBe(true);
  });
});

describe("state derivation", () => {
  const dueAt = Temporal.Instant.from("2026-08-23T05:00:00.000Z");

  it("derives submitted for an active record", () => {
    const record = { recordedAt: dueAt, voidedAt: null };
    expect(deriveRecordDisplayState({ record, dueAt })).toBe("submitted");
    expect(deriveRecordEntryState(record)).toBe("submitted");
  });

  it("derives voided for a retained voided record", () => {
    const record = {
      recordedAt: dueAt,
      voidedAt: Temporal.Instant.from("2026-08-23T07:00:00.000Z"),
    };
    expect(deriveRecordDisplayState({ record, dueAt })).toBe("voided");
    expect(deriveRecordEntryState(record)).toBe("voided");
  });

  it("derives missed when there is no record and a finite deadline", () => {
    expect(deriveRecordDisplayState({ record: null, dueAt })).toBe("missed");
    expect(deriveRecordEntryState(null)).toBe("none");
  });

  it("derives open when there is no record and no deadline", () => {
    expect(deriveRecordDisplayState({ record: null, dueAt: null })).toBe(
      "open",
    );
  });
});

describe("timing derivation", () => {
  const dueAt = Temporal.Instant.from("2026-08-23T05:00:00.000Z");

  it("is on_time when the record lands at or before the due instant", () => {
    expect(
      deriveRecordTiming({
        record: {
          recordedAt: Temporal.Instant.from("2026-08-23T04:00:00.000Z"),
          voidedAt: null,
        },
        dueAt,
      }),
    ).toBe("on_time");
    expect(
      deriveRecordTiming({
        record: { recordedAt: dueAt, voidedAt: null },
        dueAt,
      }),
    ).toBe("on_time");
  });

  it("is late one millisecond past the due instant", () => {
    expect(
      deriveRecordTiming({
        record: {
          recordedAt: dueAt.add({ milliseconds: 1 }),
          voidedAt: null,
        },
        dueAt,
      }),
    ).toBe("late");
  });

  it("is not_submitted without an active submission", () => {
    expect(deriveRecordTiming({ record: null, dueAt })).toBe("not_submitted");
    expect(
      deriveRecordTiming({
        record: { recordedAt: dueAt, voidedAt: currentInstant() },
        dueAt,
      }),
    ).toBe("not_submitted");
  });

  it("is no_deadline for an active record against a null dueAt, not late", () => {
    expect(
      deriveRecordTiming({
        record: {
          recordedAt: Temporal.Instant.from("2026-09-01T00:00:00.000Z"),
          voidedAt: null,
        },
        dueAt: null,
      }),
    ).toBe("no_deadline");
  });

  it("is not_submitted, not no_deadline, for a voided record against a null dueAt", () => {
    expect(
      deriveRecordTiming({
        record: { recordedAt: dueAt, voidedAt: currentInstant() },
        dueAt: null,
      }),
    ).toBe("not_submitted");
  });
});

describe("result derivation", () => {
  it("keeps the stored record result, including on a voided record", () => {
    expect(deriveRecordResult({ result: "pass" })).toBe("pass");
    expect(deriveRecordResult({ result: "fail" })).toBe("fail");
  });

  it("is not_evaluated without a record", () => {
    expect(deriveRecordResult(null)).toBe("not_evaluated");
  });
});

const LOCATION_ID = "66666666-6666-4666-8666-666666666666";

function parseReport(query: Record<string, unknown> = {}) {
  return recordsReportQuerySchema.safeParse({
    dateFrom: DATE_FROM,
    dateTo: DATE_TO,
    ...query,
  });
}

describe("recordsReportQuerySchema", () => {
  it("keeps the report constants pinned", () => {
    expect(RECORDS_PRINT_MAX_ROWS).toBe(5000);
    expect(RECORDS_REPORT_STATUS).toEqual({ OK: "ok", TOO_LARGE: "too_large" });
  });

  it("accepts a bare date range with no filters", () => {
    const result = parseReport();

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      dateFrom: DATE_FROM,
      dateTo: DATE_TO,
      category: undefined,
      state: undefined,
      result: undefined,
      check: undefined,
      target: undefined,
      recordedBy: undefined,
    });
  });

  it.each(["page", "pageSize", "sortBy", "sortOrder", "search"])(
    "rejects the grid-only field %s",
    (field) => {
      expect(parseReport({ [field]: "1" }).success).toBe(false);
    },
  );

  it("normalizes comma multi-select values the same way the grid does", () => {
    const result = parseReport({ state: "voided,submitted,submitted" });

    expect(result.data?.state).toEqual(["submitted", "voided"]);
  });

  it("round-trips state=open", () => {
    expect(parseReport({ state: "open" }).data?.state).toEqual(["open"]);
  });

  it.each(["pending", "upcoming"])(
    "rejects the operational state %s",
    (state) => {
      expect(parseReport({ state }).success).toBe(false);
    },
  );

  it("rejects a reversed range", () => {
    expect(parseReport({ dateFrom: DATE_TO, dateTo: DATE_FROM }).success).toBe(
      false,
    );
  });

  it("rejects a date that is not a real calendar day", () => {
    expect(parseReport({ dateFrom: "2026-02-30" }).success).toBe(false);
  });

  it.each([
    ["60-day", "2026-06-25", "2026-08-23"],
    ["90-day", "2026-05-26", "2026-08-23"],
    ["one-year", "2025-08-23", "2026-08-23"],
    ["leap-year", "2028-02-01", "2028-03-01"],
    ["DST boundary", "2026-03-28", "2026-03-30"],
  ])("imposes no span cap on a %s range", (_label, dateFrom, dateTo) => {
    expect(parseReport({ dateFrom, dateTo }).success).toBe(true);
  });
});

describe("recordsReportSearchParamsSchema", () => {
  it("requires a uuid locationId", () => {
    expect(
      recordsReportSearchParamsSchema.safeParse({
        dateFrom: DATE_FROM,
        dateTo: DATE_TO,
        locationId: LOCATION_ID,
      }).success,
    ).toBe(true);

    expect(
      recordsReportSearchParamsSchema.safeParse({
        dateFrom: DATE_FROM,
        dateTo: DATE_TO,
        locationId: "not-a-uuid",
      }).success,
    ).toBe(false);
  });

  it("rejects a repeated search param arriving as an array", () => {
    expect(
      recordsReportSearchParamsSchema.safeParse({
        dateFrom: DATE_FROM,
        dateTo: DATE_TO,
        locationId: LOCATION_ID,
        state: ["open", "missed"],
      }).success,
    ).toBe(false);
  });

  it("defaults the layout to the chronological list and accepts the others", () => {
    const base = {
      dateFrom: DATE_FROM,
      dateTo: DATE_TO,
      locationId: LOCATION_ID,
    };

    expect(recordsReportSearchParamsSchema.parse(base).layout).toBe(
      RECORDS_REPORT_LAYOUT.LIST,
    );
    for (const layout of Object.values(RECORDS_REPORT_LAYOUT)) {
      expect(
        recordsReportSearchParamsSchema.parse({ ...base, layout }).layout,
      ).toBe(layout);
    }
    expect(
      recordsReportSearchParamsSchema.safeParse({ ...base, layout: "matrix" })
        .success,
    ).toBe(false);
  });

  it("takes an optional deviations section for the journal pack", () => {
    const base = {
      dateFrom: DATE_FROM,
      dateTo: DATE_TO,
      locationId: LOCATION_ID,
    };

    expect(
      recordsReportSearchParamsSchema.parse(base).deviations,
    ).toBeUndefined();
    expect(
      recordsReportSearchParamsSchema.parse({ ...base, deviations: "include" })
        .deviations,
    ).toBe("include");
    expect(
      recordsReportSearchParamsSchema.safeParse({ ...base, deviations: "yes" })
        .success,
    ).toBe(false);
  });

  it("is the only schema that takes a layout: the API never sees one", () => {
    expect(
      parseReport({ layout: RECORDS_REPORT_LAYOUT.JOURNALS }).success,
    ).toBe(false);
  });
});

describe("recordsReportResponseSchema", () => {
  const generatedAt = "2026-08-23T09:00:00.000Z";

  it("parses a complete report", () => {
    const result = recordsReportResponseSchema.safeParse({
      status: "ok",
      generatedAt,
      total: 1,
      items: [item()],
      checkVersions: {},
    });

    expect(result.success).toBe(true);
  });

  it("parses a zero-record report", () => {
    const result = recordsReportResponseSchema.safeParse({
      status: "ok",
      generatedAt,
      total: 0,
      items: [],
      checkVersions: {},
    });

    expect(result.success).toBe(true);
  });

  it("parses the size-limit outcome with its count", () => {
    const result = recordsReportResponseSchema.safeParse({
      status: "too_large",
      generatedAt,
      total: 5001,
      limit: RECORDS_PRINT_MAX_ROWS,
    });

    expect(result.success).toBe(true);
  });

  it("never lets the size-limit outcome carry rows", () => {
    const result = recordsReportResponseSchema.safeParse({
      status: "too_large",
      generatedAt,
      total: 5001,
      limit: RECORDS_PRINT_MAX_ROWS,
      items: [item()],
    });

    expect(result.success).toBe(false);
  });
});

describe("print scope filters", () => {
  const CHECK_A = "66666666-6666-4666-8666-666666666666";
  const OTHER_TARGET = "88888888-8888-4888-8888-888888888888";

  it("accepts late as the only timing filter", () => {
    expect(parse({ timing: "late" }).success).toBe(true);
    expect(parse({ timing: "on_time" }).success).toBe(false);
  });

  it("parses excluded items into sorted, de-duplicated pairs", () => {
    const parsed = recordsReportQuerySchema.parse({
      dateFrom: DATE_FROM,
      dateTo: DATE_TO,
      exclude: `${CHECK_A}:${OTHER_TARGET},${CHECK_A}:${TARGET_ID},${CHECK_A}:${OTHER_TARGET}`,
    });

    expect(parsed.exclude).toEqual([
      { checkId: CHECK_A, targetId: TARGET_ID },
      { checkId: CHECK_A, targetId: OTHER_TARGET },
    ]);
  });

  it("round-trips through the serializer", () => {
    const pairs = [
      { checkId: CHECK_A, targetId: OTHER_TARGET },
      { checkId: CHECK_A, targetId: TARGET_ID },
    ];
    const parsed = recordsReportQuerySchema.parse({
      dateFrom: DATE_FROM,
      dateTo: DATE_TO,
      exclude: serializeRecordsExclude(pairs),
    });

    expect(serializeRecordsExclude(parsed.exclude!)).toBe(
      serializeRecordsExclude(pairs),
    );
  });

  it("rejects a malformed pair and too many pairs", () => {
    const base = { dateFrom: DATE_FROM, dateTo: DATE_TO };
    expect(
      recordsReportQuerySchema.safeParse({ ...base, exclude: CHECK_A }).success,
    ).toBe(false);
    expect(
      recordsReportQuerySchema.safeParse({
        ...base,
        exclude: `${CHECK_A}:not-a-uuid`,
      }).success,
    ).toBe(false);
    const tooMany = Array.from(
      { length: RECORDS_ID_FILTER_MAX + 1 },
      (_, index) =>
        `${CHECK_A}:${String(index).padStart(8, "0")}-0000-4000-8000-000000000000`,
    ).join(",");
    expect(
      recordsReportQuerySchema.safeParse({ ...base, exclude: tooMany }).success,
    ).toBe(false);
  });

  it("accepts a search and the outcome filter on the list", () => {
    const parsed = recordsListQuerySchema.parse({
      dateFrom: DATE_FROM,
      dateTo: DATE_TO,
      search: " fridge ",
      outcome: "missed,attention",
    });
    expect(parsed.search).toBe("fridge");
    expect(parsed.outcome).toEqual(["attention", "missed"]);
    expect(parse({ outcome: "late" }).success).toBe(false);
  });

  it("lists a journal's items, empty for a whole-location check", () => {
    expect(
      recordsJournalsResponseSchema.safeParse({
        items: [
          {
            checkId: CHECK_A,
            name: "Fridge temperature",
            total: 3,
            targets: [
              {
                targetId: TARGET_ID,
                name: "Walls",
                kind: "component",
                areaName: "Cutting room",
                total: 3,
              },
            ],
          },
          { checkId: OTHER_TARGET, name: "Opening", total: 1, targets: [] },
        ],
      }).success,
    ).toBe(true);
  });
});
