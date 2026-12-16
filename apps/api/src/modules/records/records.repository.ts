import {
  RECORD_DISPLAY_STATE,
  RECORD_OUTCOME,
  RECORD_RESULT,
  RECORD_TIMING,
  type RECORDS_TIMING_FILTER_VALUES,
  type RecordDisplayState,
  type RecordOutcome,
  type RecordResult,
  type RecordValues,
  type RecordsExcludedItem,
  type RecordsSortField,
  type ResolvedLimits,
  type SortOrder,
} from "@haccp/shared";
import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  not,
  notExists,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias, union, unionAll, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { DbClient } from "../../core/db/client.js";
import { checkVersions } from "../../core/db/schema/check-versions.js";
import { checks } from "../../core/db/schema/checks.js";
import { locations } from "../../core/db/schema/locations.js";
import { targets } from "../../core/db/schema/targets.js";
import { checkOccurrences } from "../../core/db/schema/check-occurrences.js";
import {
  checkRecordDeviationAnswers,
  checkRecordDeviations,
} from "../../core/db/schema/check-record-deviations.js";
import { checkRecords } from "../../core/db/schema/check-records.js";
import { users } from "../../core/db/schema/users.js";
import {
  parentTargets,
  targetLabelColumns,
  withTargetLabel,
} from "../targets/target-label.js";

const createdByUser = alias(users, "records_created_by");
const recordedByUser = alias(users, "records_recorded_by");
const voidedByUser = alias(users, "records_voided_by");

export type RecordsScope = {
  locationId: string;
  organizationId: string;
  dateFrom: string;
  dateTo: string;
  now: Date;
};

type RecordsTimingFilter = (typeof RECORDS_TIMING_FILTER_VALUES)[number];

export type RecordsFilters = {
  search?: string;
  category?: string[];
  state?: RecordDisplayState[];
  result?: RecordResult[];
  timing?: RecordsTimingFilter[];
  outcome?: RecordOutcome[];
  check?: string[];
  target?: string[];
  recordedBy?: string[];
  exclude?: RecordsExcludedItem[];
};

export type RecordsPageParams = RecordsScope & {
  filters: RecordsFilters;
  sortBy: RecordsSortField;
  sortOrder: SortOrder;
  limit: number;
  offset: number;
};

export type RecordRow = {
  /** The record id when there is a record, else the occurrence id. */
  rowId: string;
  occurrenceId: string | null;
  checkScheduleId: string | null;
  entryDate: string;
  entryTime: string;
  availableAt: Date | null;
  dueAt: Date | null;
  title: string;
  checkVersionId: string;
  category: string;
  targetId: string | null;
  targetName: string | null;
  targetKind: string | null;
  targetAreaId: string | null;
  targetAreaName: string | null;
  resolvedLimits: ResolvedLimits;
  /** Shared by the rows that fold into one room; null for a row on its own. */
  roomKey: string | null;
  recordId: string | null;
  recordCreatedAt: Date | null;
  recordedAt: Date | null;
  voidedAt: Date | null;
  createdById: string | null;
  createdByFirstName: string | null;
  createdByLastName: string | null;
  recordedById: string | null;
  recordedByFirstName: string | null;
  recordedByLastName: string | null;
  voidedById: string | null;
  voidedByFirstName: string | null;
  voidedByLastName: string | null;
  recordResult: string | null;
  values: RecordValues | null;
};

/** One row per corrective answer; a deviation with a note alone has a single row with no answer. */
export type RecordCorrectiveRow = {
  checkRecordId: string;
  note: string | null;
  answerId: string | null;
  label: string | null;
};

/** Output names both branches share, so the union can be ordered by them. */
const COLUMN = {
  rowId: "row_id",
  entryDate: "row_entry_date",
  entryTime: "row_entry_time",
  title: "row_title",
  targetName: "row_target_name",
  targetAreaName: "row_target_area_name",
  roomKey: "row_room_key",
  lineKey: "row_line_key",
} as const;

/** Only a check without a measurement folds: a reading is what the reader came for. */
const recordRoomKey = sql<
  string | null
>`case when ${checkRecords.targetAreaId} is not null and ${checkRecords.targetAreaName} is not null and not ${checkVersions.hasMeasurement} then concat_ws('|', ${checkRecords.entryDate}, ${checkRecords.entryTime}, coalesce(${checkRecords.checkScheduleId}, ${checkRecords.checkVersionId}), ${checkRecords.targetAreaId}) end`;

/** The same key as a record of the same check, so a room holds its recorded and missed rows together. */
const occurrenceRoomKey = sql<
  string | null
>`case when ${checkOccurrences.targetAreaId} is not null and ${checkOccurrences.targetAreaName} is not null and not ${checkVersions.hasMeasurement} then concat_ws('|', ${checkOccurrences.occurrenceDate}, ${checkOccurrences.scheduledTime}, ${checkOccurrences.checkScheduleId}, ${checkOccurrences.targetAreaId}) end`;

/** A line is what the list shows as one row: a room, or a row on its own. */
const recordLineKey = sql<string>`coalesce(${recordRoomKey}, ${checkRecords.id}::text)`;
const occurrenceLineKey = sql<string>`coalesce(${occurrenceRoomKey}, ${checkOccurrences.id}::text)`;

function lineKeyOf(row: { roomKey: string | null; rowId: string }): string {
  return row.roomKey ?? row.rowId;
}

/** Rows that are records: every record in range is audit evidence, whether or not it fulfils an occurrence. */
function recordScopeCondition(scope: RecordsScope): SQL {
  return and(
    eq(checkRecords.locationId, scope.locationId),
    eq(locations.organizationId, scope.organizationId),
    gte(checkRecords.entryDate, scope.dateFrom),
    lte(checkRecords.entryDate, scope.dateTo),
  )!;
}

/**
 * Rows that are occurrences with no record: a finite deadline makes one eligible once due,
 * and a no-deadline one once opened, so unrecorded work still ahead stays operational.
 */
function occurrenceScopeCondition(scope: RecordsScope): SQL {
  return and(
    eq(checkOccurrences.locationId, scope.locationId),
    eq(locations.organizationId, scope.organizationId),
    gte(checkOccurrences.occurrenceDate, scope.dateFrom),
    lte(checkOccurrences.occurrenceDate, scope.dateTo),
    notExists(
      sql`(select 1 from ${checkRecords} where ${checkRecords.occurrenceId} = ${checkOccurrences.id})`,
    ),
    or(
      and(
        isNotNull(checkOccurrences.dueAt),
        lte(checkOccurrences.dueAt, scope.now),
      ),
      and(
        isNull(checkOccurrences.dueAt),
        lte(checkOccurrences.availableAt, scope.now),
      ),
    ),
  )!;
}

/** A filter either narrows a branch, leaves it whole (undefined), or rules it out entirely (null). */
type BranchFilter = SQL | undefined | null;

function recordStateFilter(states: RecordDisplayState[]): BranchFilter {
  const conditions = states.flatMap((state) => {
    if (state === RECORD_DISPLAY_STATE.SUBMITTED) {
      return [isNull(checkRecords.voidedAt)];
    }
    if (state === RECORD_DISPLAY_STATE.VOIDED) {
      return [isNotNull(checkRecords.voidedAt)];
    }
    return [];
  });
  return conditions.length === 0 ? null : or(...conditions)!;
}

function occurrenceStateFilter(states: RecordDisplayState[]): BranchFilter {
  const conditions = states.flatMap((state) => {
    if (state === RECORD_DISPLAY_STATE.MISSED) {
      return [isNotNull(checkOccurrences.dueAt)];
    }
    if (state === RECORD_DISPLAY_STATE.OPEN) {
      return [isNull(checkOccurrences.dueAt)];
    }
    return [];
  });
  return conditions.length === 0 ? null : or(...conditions)!;
}

function recordResultFilter(results: RecordResult[]): BranchFilter {
  return inArray(checkRecords.result, results);
}

/** An occurrence without a record was never evaluated. */
function occurrenceResultFilter(results: RecordResult[]): BranchFilter {
  return results.includes(RECORD_RESULT.NOT_EVALUATED) ? undefined : null;
}

/** `dueAt` comes from the left-joined occurrence, so every records query must join it. */
function recordTimingFilter(timings: RecordsTimingFilter[]): BranchFilter {
  return timings.includes(RECORD_TIMING.LATE)
    ? and(
        isNull(checkRecords.voidedAt),
        isNotNull(checkOccurrences.dueAt),
        gt(checkRecords.recordedAt, checkOccurrences.dueAt),
      )!
    : null;
}

/** An unrecorded occurrence has no submission to be late. */
function occurrenceTimingFilter(): BranchFilter {
  return null;
}

const RECORD_OUTCOME_RESULT: Partial<Record<RecordOutcome, RecordResult>> = {
  [RECORD_OUTCOME.PASSED]: RECORD_RESULT.PASS,
  [RECORD_OUTCOME.ATTENTION]: RECORD_RESULT.FAIL,
  [RECORD_OUTCOME.RECORDED]: RECORD_RESULT.NOT_EVALUATED,
};

/** A voided record's result no longer counts, so only live records pass, fail or stand recorded. */
function recordOutcomeFilter(outcomes: RecordOutcome[]): BranchFilter {
  const conditions = outcomes.flatMap((outcome) => {
    if (outcome === RECORD_OUTCOME.VOIDED) {
      return [isNotNull(checkRecords.voidedAt)];
    }
    const result = RECORD_OUTCOME_RESULT[outcome];
    return result === undefined
      ? []
      : [and(isNull(checkRecords.voidedAt), eq(checkRecords.result, result))!];
  });
  return conditions.length === 0 ? null : or(...conditions)!;
}

function occurrenceOutcomeFilter(outcomes: RecordOutcome[]): BranchFilter {
  const conditions = outcomes.flatMap((outcome) => {
    if (outcome === RECORD_OUTCOME.MISSED) {
      return [isNotNull(checkOccurrences.dueAt)];
    }
    if (outcome === RECORD_OUTCOME.OPEN) {
      return [isNull(checkOccurrences.dueAt)];
    }
    return [];
  });
  return conditions.length === 0 ? null : or(...conditions)!;
}

/** Wildcards in the term must match literally, or a search for "100%" would match everything. */
function searchFilter(term: string, columns: readonly AnyPgColumn[]): SQL {
  const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
  return or(
    ...columns.map((column) => sql`${column} ilike ${pattern} escape '\\'`),
  )!;
}

/** The null guard matters: `not (… and target = y)` is NULL, not true, for a row with no item. */
function excludeFilter(
  targetColumn: AnyPgColumn,
  pairs: RecordsExcludedItem[],
): SQL {
  return or(
    isNull(targetColumn),
    not(
      or(
        ...pairs.map((pair) =>
          and(eq(checks.id, pair.checkId), eq(targetColumn, pair.targetId)),
        ),
      )!,
    ),
  )!;
}

/** What a filter reads on one side of the union. */
type Branch = {
  scope: SQL;
  stateFilter: (states: RecordDisplayState[]) => BranchFilter;
  resultFilter: (results: RecordResult[]) => BranchFilter;
  timingFilter: (timings: RecordsTimingFilter[]) => BranchFilter;
  outcomeFilter: (outcomes: RecordOutcome[]) => BranchFilter;
  /** The check's and the item's names as snapshotted on this side. */
  searchColumns: readonly AnyPgColumn[];
  targetColumn: AnyPgColumn;
  /** Null rules the branch out under a person filter: an unrecorded occurrence has nobody who recorded it. */
  recordedByColumn: AnyPgColumn | null;
};

function hasValues<T>(values: T[] | undefined): values is T[] {
  return values !== undefined && values.length > 0;
}

function combineFilters(branch: Branch, filters: RecordsFilters): SQL | null {
  const conditions: SQL[] = [branch.scope];

  if (hasValues(filters.category)) {
    conditions.push(inArray(checks.category, filters.category));
  }
  if (hasValues(filters.check)) {
    conditions.push(inArray(checks.id, filters.check));
  }
  if (hasValues(filters.target)) {
    conditions.push(inArray(branch.targetColumn, filters.target));
  }
  if (hasValues(filters.exclude)) {
    conditions.push(excludeFilter(branch.targetColumn, filters.exclude));
  }
  if (filters.search !== undefined && filters.search !== "") {
    conditions.push(searchFilter(filters.search, branch.searchColumns));
  }

  const narrowed: BranchFilter[] = [
    hasValues(filters.state) ? branch.stateFilter(filters.state) : undefined,
    hasValues(filters.result) ? branch.resultFilter(filters.result) : undefined,
    hasValues(filters.timing) ? branch.timingFilter(filters.timing) : undefined,
    hasValues(filters.outcome)
      ? branch.outcomeFilter(filters.outcome)
      : undefined,
    hasValues(filters.recordedBy)
      ? branch.recordedByColumn === null
        ? null
        : inArray(branch.recordedByColumn, filters.recordedBy)
      : undefined,
  ];

  for (const condition of narrowed) {
    if (condition === null) return null;
    if (condition !== undefined) conditions.push(condition);
  }

  return and(...conditions)!;
}

function recordBranchCondition(params: {
  scope: RecordsScope;
  filters: RecordsFilters;
}): SQL | null {
  return combineFilters(
    {
      scope: recordScopeCondition(params.scope),
      stateFilter: recordStateFilter,
      resultFilter: recordResultFilter,
      timingFilter: recordTimingFilter,
      outcomeFilter: recordOutcomeFilter,
      searchColumns: [
        checkRecords.title,
        checkRecords.targetName,
        checkRecords.targetAreaName,
      ],
      targetColumn: checkRecords.targetId,
      recordedByColumn: checkRecords.recordedByUserId,
    },
    params.filters,
  );
}

function occurrenceBranchCondition(params: {
  scope: RecordsScope;
  filters: RecordsFilters;
}): SQL | null {
  return combineFilters(
    {
      scope: occurrenceScopeCondition(params.scope),
      stateFilter: occurrenceStateFilter,
      resultFilter: occurrenceResultFilter,
      timingFilter: occurrenceTimingFilter,
      outcomeFilter: occurrenceOutcomeFilter,
      searchColumns: [
        checkOccurrences.title,
        checkOccurrences.targetName,
        checkOccurrences.targetAreaName,
      ],
      targetColumn: checkOccurrences.targetId,
      recordedByColumn: null,
    },
    params.filters,
  );
}

function column(name: string): SQL {
  return sql.identifier(name) as unknown as SQL;
}

/** Room then item keeps a check's rows adjacent; the caller ends the ordering in a unique key. */
function sortTerms(
  sortBy: RecordsSortField,
  sortOrder: SortOrder,
): [string, SQL][] {
  const direction = sortOrder === "desc" ? sql`desc` : sql`asc`;
  const asc = sql`asc`;

  const withinCheck: [string, SQL][] = [
    [COLUMN.targetAreaName, asc],
    [COLUMN.targetName, asc],
  ];
  return sortBy === "title"
    ? [
        [COLUMN.title, direction],
        [COLUMN.entryDate, asc],
        [COLUMN.entryTime, asc],
        ...withinCheck,
      ]
    : [
        [COLUMN.entryDate, direction],
        [COLUMN.entryTime, direction],
        [COLUMN.title, asc],
        ...withinCheck,
      ];
}

/** Every ordering ends in the row id, or limit/offset paging can repeat and drop rows. */
function orderByTerms(sortBy: RecordsSortField, sortOrder: SortOrder): SQL[] {
  return [
    ...sortTerms(sortBy, sortOrder).map(
      ([name, dir]) => sql`${column(name)} ${dir}`,
    ),
    sql`${column(COLUMN.rowId)} asc`,
  ];
}

/** A line sorts by its first row, so lines of one row each keep the row order exactly. */
function lineOrderByTerms(
  sortBy: RecordsSortField,
  sortOrder: SortOrder,
): SQL[] {
  return [
    ...sortTerms(sortBy, sortOrder).map(
      ([name, dir]) => sql`min(${column(name)}) ${dir}`,
    ),
    sql`${column(COLUMN.lineKey)} asc`,
  ];
}

function nullableTimestamp(column: AnyPgColumn): SQL<Date | null> {
  return sql`${column}`.mapWith(column) as SQL<Date | null>;
}

/** Record fields are widened to nullable so the union with unrecorded occurrences type-checks. */
function selectRecords(db: DbClient, where: SQL) {
  return db
    .select({
      rowId: sql<string>`${checkRecords.id}`.as(COLUMN.rowId),
      occurrenceId: checkRecords.occurrenceId,
      checkScheduleId: checkRecords.checkScheduleId,
      entryDate: sql<string>`${checkRecords.entryDate}`.as(COLUMN.entryDate),
      entryTime: sql<string>`${checkRecords.entryTime}`.as(COLUMN.entryTime),
      availableAt: checkOccurrences.availableAt,
      dueAt: checkOccurrences.dueAt,
      title: sql<string>`${checkRecords.title}`.as(COLUMN.title),
      checkVersionId: checkRecords.checkVersionId,
      category: checks.category,
      targetId: checkRecords.targetId,
      targetName: sql<string | null>`${checkRecords.targetName}`.as(
        COLUMN.targetName,
      ),
      targetKind: targets.kind,
      targetAreaId: checkRecords.targetAreaId,
      targetAreaName: sql<string | null>`${checkRecords.targetAreaName}`.as(
        COLUMN.targetAreaName,
      ),
      resolvedLimits: checkRecords.resolvedLimits,
      roomKey: recordRoomKey.as(COLUMN.roomKey),
      recordId: sql<string | null>`${checkRecords.id}`,
      recordCreatedAt: nullableTimestamp(checkRecords.createdAt),
      recordedAt: nullableTimestamp(checkRecords.recordedAt),
      voidedAt: checkRecords.voidedAt,
      createdById: createdByUser.id,
      createdByFirstName: createdByUser.firstName,
      createdByLastName: createdByUser.lastName,
      recordedById: recordedByUser.id,
      recordedByFirstName: recordedByUser.firstName,
      recordedByLastName: recordedByUser.lastName,
      voidedById: voidedByUser.id,
      voidedByFirstName: voidedByUser.firstName,
      voidedByLastName: voidedByUser.lastName,
      recordResult: sql<string | null>`${checkRecords.result}`,
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- adds the left join's null; the rule can't see SQL<T>'s phantom type
      values: sql`${checkRecords.values}`.mapWith(
        checkRecords.values,
      ) as SQL<RecordValues | null>,
    })
    .from(checkRecords)
    .innerJoin(locations, eq(locations.id, checkRecords.locationId))
    .leftJoin(
      checkOccurrences,
      eq(checkOccurrences.id, checkRecords.occurrenceId),
    )
    .innerJoin(checkVersions, eq(checkVersions.id, checkRecords.checkVersionId))
    .innerJoin(checks, eq(checks.id, checkVersions.checkId))
    .leftJoin(targets, eq(targets.id, checkRecords.targetId))
    .leftJoin(createdByUser, eq(createdByUser.id, checkRecords.createdByUserId))
    .leftJoin(
      recordedByUser,
      eq(recordedByUser.id, checkRecords.recordedByUserId),
    )
    .leftJoin(voidedByUser, eq(voidedByUser.id, checkRecords.voidedByUserId))
    .where(where);
}

/** Column for column with `selectRecords`; the record half is typed NULLs. */
function selectUnrecordedOccurrences(db: DbClient, where: SQL) {
  return db
    .select({
      rowId: sql<string>`${checkOccurrences.id}`.as(COLUMN.rowId),
      occurrenceId: sql<string | null>`${checkOccurrences.id}`,
      checkScheduleId: checkOccurrences.checkScheduleId,
      entryDate: sql<string>`${checkOccurrences.occurrenceDate}`.as(
        COLUMN.entryDate,
      ),
      entryTime: sql<string>`${checkOccurrences.scheduledTime}`.as(
        COLUMN.entryTime,
      ),
      availableAt: nullableTimestamp(checkOccurrences.availableAt),
      dueAt: checkOccurrences.dueAt,
      title: sql<string>`${checkOccurrences.title}`.as(COLUMN.title),
      checkVersionId: checkOccurrences.checkVersionId,
      category: checks.category,
      targetId: checkOccurrences.targetId,
      targetName: sql<string | null>`${checkOccurrences.targetName}`.as(
        COLUMN.targetName,
      ),
      targetKind: targets.kind,
      targetAreaId: checkOccurrences.targetAreaId,
      targetAreaName: sql<string | null>`${checkOccurrences.targetAreaName}`.as(
        COLUMN.targetAreaName,
      ),
      resolvedLimits: checkOccurrences.resolvedLimits,
      roomKey: occurrenceRoomKey.as(COLUMN.roomKey),
      recordId: sql<string | null>`null::uuid`,
      recordCreatedAt: sql<Date | null>`null::timestamptz`,
      recordedAt: sql<Date | null>`null::timestamptz`,
      voidedAt: sql<Date | null>`null::timestamptz`,
      createdById: sql<string | null>`null::uuid`,
      createdByFirstName: sql<string | null>`null::text`,
      createdByLastName: sql<string | null>`null::text`,
      recordedById: sql<string | null>`null::uuid`,
      recordedByFirstName: sql<string | null>`null::text`,
      recordedByLastName: sql<string | null>`null::text`,
      voidedById: sql<string | null>`null::uuid`,
      voidedByFirstName: sql<string | null>`null::text`,
      voidedByLastName: sql<string | null>`null::text`,
      recordResult: sql<string | null>`null::text`,
      values: sql<RecordValues | null>`null::jsonb`,
    })
    .from(checkOccurrences)
    .innerJoin(locations, eq(locations.id, checkOccurrences.locationId))
    .innerJoin(
      checkVersions,
      eq(checkVersions.id, checkOccurrences.checkVersionId),
    )
    .innerJoin(checks, eq(checks.id, checkVersions.checkId))
    .leftJoin(targets, eq(targets.id, checkOccurrences.targetId))
    .where(where);
}

/** What a line is keyed and sorted by, without the columns only a fetched row needs. */
function selectRecordLines(db: DbClient, where: SQL) {
  return db
    .select({
      lineKey: recordLineKey.as(COLUMN.lineKey),
      entryDate: sql<string>`${checkRecords.entryDate}`.as(COLUMN.entryDate),
      entryTime: sql<string>`${checkRecords.entryTime}`.as(COLUMN.entryTime),
      title: sql<string>`${checkRecords.title}`.as(COLUMN.title),
      targetName: sql<string | null>`${checkRecords.targetName}`.as(
        COLUMN.targetName,
      ),
      targetAreaName: sql<string | null>`${checkRecords.targetAreaName}`.as(
        COLUMN.targetAreaName,
      ),
    })
    .from(checkRecords)
    .innerJoin(locations, eq(locations.id, checkRecords.locationId))
    .leftJoin(
      checkOccurrences,
      eq(checkOccurrences.id, checkRecords.occurrenceId),
    )
    .innerJoin(checkVersions, eq(checkVersions.id, checkRecords.checkVersionId))
    .innerJoin(checks, eq(checks.id, checkVersions.checkId))
    .where(where);
}

function selectUnrecordedOccurrenceLines(db: DbClient, where: SQL) {
  return db
    .select({
      lineKey: occurrenceLineKey.as(COLUMN.lineKey),
      entryDate: sql<string>`${checkOccurrences.occurrenceDate}`.as(
        COLUMN.entryDate,
      ),
      entryTime: sql<string>`${checkOccurrences.scheduledTime}`.as(
        COLUMN.entryTime,
      ),
      title: sql<string>`${checkOccurrences.title}`.as(COLUMN.title),
      targetName: sql<string | null>`${checkOccurrences.targetName}`.as(
        COLUMN.targetName,
      ),
      targetAreaName: sql<string | null>`${checkOccurrences.targetAreaName}`.as(
        COLUMN.targetAreaName,
      ),
    })
    .from(checkOccurrences)
    .innerJoin(locations, eq(locations.id, checkOccurrences.locationId))
    .innerJoin(
      checkVersions,
      eq(checkVersions.id, checkOccurrences.checkVersionId),
    )
    .innerJoin(checks, eq(checks.id, checkVersions.checkId))
    .where(where);
}

type BranchConditions = { record: SQL | null; occurrence: SQL | null };

function branchConditions(
  params: RecordsScope & { filters: RecordsFilters },
): BranchConditions {
  return {
    record: recordBranchCondition({ scope: params, ...params }),
    occurrence: occurrenceBranchCondition({ scope: params, ...params }),
  };
}

/** A room can hold rows of both branches, so lines are told apart over the union, never per branch. */
function linesSubquery(db: DbClient, where: BranchConditions) {
  if (where.record && where.occurrence) {
    return unionAll(
      selectRecordLines(db, where.record),
      selectUnrecordedOccurrenceLines(db, where.occurrence),
    ).as("lines");
  }
  if (where.record) return selectRecordLines(db, where.record).as("lines");
  if (where.occurrence) {
    return selectUnrecordedOccurrenceLines(db, where.occurrence).as("lines");
  }
  return null;
}

async function findRowsOfLines(
  db: DbClient,
  where: BranchConditions,
  lineKeys: string[],
  order: SQL[],
): Promise<RecordRow[]> {
  const record = where.record
    ? and(where.record, inArray(recordLineKey, lineKeys))!
    : null;
  const occurrence = where.occurrence
    ? and(where.occurrence, inArray(occurrenceLineKey, lineKeys))!
    : null;

  if (record && occurrence) {
    return unionAll(
      selectRecords(db, record),
      selectUnrecordedOccurrences(db, occurrence),
    ).orderBy(...order);
  }
  if (record) return selectRecords(db, record).orderBy(...order);
  if (occurrence) {
    return selectUnrecordedOccurrences(db, occurrence).orderBy(...order);
  }
  return [];
}

async function countRecords(db: DbClient, where: SQL): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)`.mapWith(Number) })
    .from(checkRecords)
    .innerJoin(locations, eq(locations.id, checkRecords.locationId))
    .leftJoin(
      checkOccurrences,
      eq(checkOccurrences.id, checkRecords.occurrenceId),
    )
    .innerJoin(checkVersions, eq(checkVersions.id, checkRecords.checkVersionId))
    .innerJoin(checks, eq(checks.id, checkVersions.checkId))
    .where(where);

  return row?.total ?? 0;
}

async function countUnrecordedOccurrences(
  db: DbClient,
  where: SQL,
): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)`.mapWith(Number) })
    .from(checkOccurrences)
    .innerJoin(locations, eq(locations.id, checkOccurrences.locationId))
    .innerJoin(
      checkVersions,
      eq(checkVersions.id, checkOccurrences.checkVersionId),
    )
    .innerJoin(checks, eq(checks.id, checkVersions.checkId))
    .where(where);

  return row?.total ?? 0;
}

/** One check × item group; the item columns are null for rows with no item. */
export type RecordsJournalCountRow = {
  checkId: string;
  checkName: string;
  targetId: string | null;
  targetName: string | null;
  targetKind: string | null;
  areaName: string | null;
  total: number;
};

/** The item's current name, not the row snapshot: the dialog names the item as it is today. */
const journalCountColumns = {
  checkId: checks.id,
  checkName: checks.name,
  targetId: targets.id,
  targetName: targets.name,
  targetKind: targets.kind,
  areaName: parentTargets.name,
  total: sql<number>`count(*)`.mapWith(Number),
};

const journalCountGroupBy = [
  checks.id,
  checks.name,
  targets.id,
  targets.name,
  targets.kind,
  parentTargets.name,
];

async function countRecordsByCheckAndTarget(
  db: DbClient,
  where: SQL,
): Promise<RecordsJournalCountRow[]> {
  return db
    .select(journalCountColumns)
    .from(checkRecords)
    .innerJoin(locations, eq(locations.id, checkRecords.locationId))
    .leftJoin(
      checkOccurrences,
      eq(checkOccurrences.id, checkRecords.occurrenceId),
    )
    .innerJoin(checkVersions, eq(checkVersions.id, checkRecords.checkVersionId))
    .innerJoin(checks, eq(checks.id, checkVersions.checkId))
    .leftJoin(targets, eq(targets.id, checkRecords.targetId))
    .leftJoin(parentTargets, eq(parentTargets.id, targets.parentId))
    .where(where)
    .groupBy(...journalCountGroupBy);
}

async function countUnrecordedOccurrencesByCheckAndTarget(
  db: DbClient,
  where: SQL,
): Promise<RecordsJournalCountRow[]> {
  return db
    .select(journalCountColumns)
    .from(checkOccurrences)
    .innerJoin(locations, eq(locations.id, checkOccurrences.locationId))
    .innerJoin(
      checkVersions,
      eq(checkVersions.id, checkOccurrences.checkVersionId),
    )
    .innerJoin(checks, eq(checks.id, checkVersions.checkId))
    .leftJoin(targets, eq(targets.id, checkOccurrences.targetId))
    .leftJoin(parentTargets, eq(parentTargets.id, targets.parentId))
    .where(where)
    .groupBy(...journalCountGroupBy);
}

export type RecordsFilterOptionRow = {
  id: string;
  name: string;
  archivedAt: Date | null;
};

export type RecordsPersonRow = {
  id: string;
  firstName: string;
  lastName: string;
};

export const recordsRepository = {
  /** Loaded per page, not in the list query: its union sorts every row in range before paging. */
  async findCorrectivesByRecordIds(
    db: DbClient,
    recordIds: string[],
  ): Promise<RecordCorrectiveRow[]> {
    if (recordIds.length === 0) return [];

    return db
      .select({
        checkRecordId: checkRecordDeviations.checkRecordId,
        note: checkRecordDeviations.note,
        answerId: checkRecordDeviationAnswers.answerId,
        label: checkRecordDeviationAnswers.label,
      })
      .from(checkRecordDeviations)
      .leftJoin(
        checkRecordDeviationAnswers,
        eq(checkRecordDeviationAnswers.deviationId, checkRecordDeviations.id),
      )
      .where(inArray(checkRecordDeviations.checkRecordId, recordIds))
      .orderBy(
        checkRecordDeviations.checkRecordId,
        checkRecordDeviationAnswers.position,
      );
  },

  async findPage(
    db: DbClient,
    params: RecordsPageParams,
  ): Promise<RecordRow[]> {
    const recordWhere = recordBranchCondition({ scope: params, ...params });
    const occurrenceWhere = occurrenceBranchCondition({
      scope: params,
      ...params,
    });
    const order = orderByTerms(params.sortBy, params.sortOrder);

    // Drizzle set operations mutate their first branch, so each query builds fresh ones.
    if (recordWhere && occurrenceWhere) {
      return unionAll(
        selectRecords(db, recordWhere),
        selectUnrecordedOccurrences(db, occurrenceWhere),
      )
        .orderBy(...order)
        .limit(params.limit)
        .offset(params.offset);
    }

    if (recordWhere) {
      return selectRecords(db, recordWhere)
        .orderBy(...order)
        .limit(params.limit)
        .offset(params.offset);
    }

    if (occurrenceWhere) {
      return selectUnrecordedOccurrences(db, occurrenceWhere)
        .orderBy(...order)
        .limit(params.limit)
        .offset(params.offset);
    }

    return [];
  },

  /** Pages by line and returns every row of the page's lines, so a room is never cut by a page edge. */
  async findLinePage(
    db: DbClient,
    params: RecordsPageParams,
  ): Promise<RecordRow[]> {
    const where = branchConditions(params);
    const lines = linesSubquery(db, where);
    if (!lines) return [];

    const page = await db
      .select({ lineKey: sql<string>`${column(COLUMN.lineKey)}` })
      .from(lines)
      .groupBy(column(COLUMN.lineKey))
      .orderBy(...lineOrderByTerms(params.sortBy, params.sortOrder))
      .limit(params.limit)
      .offset(params.offset);
    if (page.length === 0) return [];

    const position = new Map(page.map((line, index) => [line.lineKey, index]));
    const rows = await findRowsOfLines(
      db,
      where,
      [...position.keys()],
      orderByTerms(params.sortBy, params.sortOrder),
    );

    return rows.sort(
      (a, b) => position.get(lineKeyOf(a))! - position.get(lineKeyOf(b))!,
    );
  },

  async countLines(
    db: DbClient,
    params: RecordsScope & { filters: RecordsFilters },
  ): Promise<number> {
    const lines = linesSubquery(db, branchConditions(params));
    if (!lines) return 0;

    const [row] = await db
      .select({
        total: sql<number>`count(distinct ${column(COLUMN.lineKey)})`.mapWith(
          Number,
        ),
      })
      .from(lines);

    return row?.total ?? 0;
  },

  async countPage(
    db: DbClient,
    params: RecordsScope & { filters: RecordsFilters },
  ): Promise<number> {
    const recordWhere = recordBranchCondition({ scope: params, ...params });
    const occurrenceWhere = occurrenceBranchCondition({
      scope: params,
      ...params,
    });

    const [records, occurrences] = await Promise.all([
      recordWhere ? countRecords(db, recordWhere) : 0,
      occurrenceWhere ? countUnrecordedOccurrences(db, occurrenceWhere) : 0,
    ]);

    return records + occurrences;
  },

  /** One entry per check × item under the same predicates as the page; the service merges the two branches. */
  async countByCheckAndTarget(
    db: DbClient,
    params: RecordsScope & { filters: RecordsFilters },
  ): Promise<RecordsJournalCountRow[]> {
    const recordWhere = recordBranchCondition({ scope: params, ...params });
    const occurrenceWhere = occurrenceBranchCondition({
      scope: params,
      ...params,
    });

    const [records, occurrences] = await Promise.all([
      recordWhere ? countRecordsByCheckAndTarget(db, recordWhere) : [],
      occurrenceWhere
        ? countUnrecordedOccurrencesByCheckAndTarget(db, occurrenceWhere)
        : [],
    ]);

    return [...records, ...occurrences];
  },

  /** Checks with a record or an occurrence at the location, archived ones included: old rows still point at them. */
  async findChecksUsedAtLocation(
    db: DbClient,
    params: { locationId: string; organizationId: string },
  ): Promise<RecordsFilterOptionRow[]> {
    const usedCheckIds = union(
      db
        .select({ checkId: checkVersions.checkId })
        .from(checkRecords)
        .innerJoin(
          checkVersions,
          eq(checkVersions.id, checkRecords.checkVersionId),
        )
        .where(eq(checkRecords.locationId, params.locationId)),
      db
        .select({ checkId: checkVersions.checkId })
        .from(checkOccurrences)
        .innerJoin(
          checkVersions,
          eq(checkVersions.id, checkOccurrences.checkVersionId),
        )
        .where(eq(checkOccurrences.locationId, params.locationId)),
    );

    return db
      .select({
        id: checks.id,
        name: checks.name,
        archivedAt: checks.archivedAt,
      })
      .from(checks)
      .where(
        and(
          eq(checks.locationId, params.locationId),
          inArray(checks.id, usedCheckIds),
        ),
      )
      .orderBy(checks.name, checks.id);
  },

  /** Every item of the location, archived ones included, each under the label its rows show. */
  async findTargetsOfLocation(
    db: DbClient,
    locationId: string,
  ): Promise<RecordsFilterOptionRow[]> {
    const rows = await db
      .select({
        targetId: targets.id,
        archivedAt: targets.archivedAt,
        ...targetLabelColumns,
      })
      .from(targets)
      .leftJoin(parentTargets, eq(parentTargets.id, targets.parentId))
      .where(eq(targets.locationId, locationId));

    return rows.map(withTargetLabel).map((row) => ({
      id: row.targetId,
      name: row.targetLabel,
      archivedAt: row.archivedAt,
    }));
  },

  /** Everyone who has recorded a check here, members who have since left included. */
  async findRecordersAtLocation(
    db: DbClient,
    locationId: string,
  ): Promise<RecordsPersonRow[]> {
    return db
      .selectDistinct({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
      })
      .from(checkRecords)
      .innerJoin(users, eq(users.id, checkRecords.recordedByUserId))
      .where(eq(checkRecords.locationId, locationId))
      .orderBy(users.firstName, users.lastName, users.id);
  },
};

export const recordsQueryInternals = {
  lineOrderByTerms,
  occurrenceBranchCondition,
  orderByTerms,
  recordBranchCondition,
};
