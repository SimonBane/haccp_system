import { randomUUID } from "node:crypto";
import {
  addCalendarDays,
  calendarDateRange,
  computeAvailableAt,
  computeDueAt,
  getWeekdayFromDate,
  ORG_ROLE,
  resolveLimits,
  sortScheduledTimes,
  startOfLocalDay,
  targetArea,
  wallClockToInstant,
  zonedDateString,
  type FormDefinition,
  type RecordCorrective,
  type ResolvedLimits,
  type TargetArea,
  currentInstant,
  isAfter,
} from "@haccp/shared";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  like,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import type { Db, DbTransaction } from "../../core/db/client.js";
import {
  checkVersions,
  checks,
  locations,
  organizationMemberLocations,
  organizationMemberships,
  organizations,
  targets,
  checkOccurrences,
  checkRecordDeviationAnswers,
  checkRecordDeviations,
  checkRecordReadings,
  checkRecords,
  checkScheduleTargets,
  checkSchedules,
  users,
  type NewCheckOccurrence,
  type NewCheckRecord,
} from "../../core/db/schema/index.js";
import { MEMBERSHIP_STATUS } from "../../core/db/schema/organization-memberships.js";
import { checkOccurrenceService } from "../../modules/check-occurrences/check-occurrence.service.js";
import {
  toDeviationRows,
  toReadingRows,
} from "../../modules/check-records/check-record.mapper.js";
import {
  createRng,
  generateEntry,
  pick,
  randomInt,
  type Rng,
} from "./answers.js";
import {
  SEED_EMAIL_DOMAIN,
  SEED_CATALOGS,
  SEED_EMAIL_PREFIX,
  SEED_CHECK_NAMES,
  SEED_ON_DEMAND,
  SEED_STAFF,
  SEED_TARGETS,
  seedStaffEmail,
  type SeedCatalog,
  type SeedCheck,
  type SeedTarget,
  type SeedVariant,
} from "./catalog.js";

export type SeedOptions = {
  clerkOrgId: string;
  days: number;
  reset: boolean;
  /** Used only when the organization does not exist yet. */
  organizationName: string;
  variant: SeedVariant;
  now?: Temporal.Instant;
};

export type SeedSummary = {
  organizationId: string;
  organizationCreated: boolean;
  location: string;
  timeZone: string;
  firstDay: string;
  today: string;
  targets: number;
  checks: number;
  schedules: number;
  staff: number;
  occurrences: number;
  records: number;
  failedRecords: number;
  voidedRecords: number;
  upcomingOccurrences: number;
};

export class SeedError extends Error {}
export class AlreadySeededError extends SeedError {}

const CHUNK_SIZE = 500;
const MISSED_CHECK_RATE = 0.03;
const VOIDED_ON_DEMAND_RATE = 0.01;

type SeededTarget = SeedTarget & {
  id: string;
  area: TargetArea | null;
};
type SeededVersion = {
  id: string;
  definition: FormDefinition;
  effectiveFrom: string;
};
type SeededCheck = SeedCheck & { id: string; seededVersions: SeededVersion[] };
type Recorder = { userId: string; name: string };

type PendingRecord = {
  row: NewCheckRecord & { id: string };
  definition: FormDefinition;
  deviation: RecordCorrective | null;
};

async function insertChunked<T>(
  rows: T[],
  insert: (chunk: T[]) => Promise<unknown>,
): Promise<void> {
  for (let index = 0; index < rows.length; index += CHUNK_SIZE) {
    await insert(rows.slice(index, index + CHUNK_SIZE));
  }
}

async function findOrCreateOrganization(
  tx: DbTransaction,
  options: SeedOptions,
) {
  const [existing] = await tx
    .select()
    .from(organizations)
    .where(
      and(
        eq(organizations.clerkOrgId, options.clerkOrgId),
        isNull(organizations.deletedAt),
      ),
    );

  if (existing) return { organization: existing, created: false };

  const [created] = await tx
    .insert(organizations)
    .values({ clerkOrgId: options.clerkOrgId, name: options.organizationName })
    .returning();
  await tx.insert(locations).values({
    organizationId: created.id,
    name: "Основен обект",
    isDefault: true,
  });

  return { organization: created, created: true };
}

async function findSeedLocation(tx: DbTransaction, organizationId: string) {
  const [location] = await tx
    .select()
    .from(locations)
    .where(eq(locations.organizationId, organizationId))
    .orderBy(desc(locations.isDefault), asc(locations.createdAt))
    .limit(1);

  if (!location)
    throw new SeedError("The organization has no location to seed");
  return location;
}

function seedStaffEmailPattern(organizationId: string): string {
  return `${SEED_EMAIL_PREFIX}%-${organizationId.slice(0, 8)}@${SEED_EMAIL_DOMAIN}`;
}

/** Removes what an earlier run created, plus anything recorded on the seeded checks since. */
async function resetSeed(
  tx: DbTransaction,
  organizationId: string,
  locationId: string,
): Promise<void> {
  const seededChecks = await tx
    .select({ id: checks.id })
    .from(checks)
    .where(
      and(
        eq(checks.locationId, locationId),
        inArray(checks.name, SEED_CHECK_NAMES),
      ),
    );
  const checkIds = seededChecks.map((check) => check.id);

  if (checkIds.length > 0) {
    const versionIds = (
      await tx
        .select({ id: checkVersions.id })
        .from(checkVersions)
        .where(inArray(checkVersions.checkId, checkIds))
    ).map((version) => version.id);
    const scheduleIds = (
      await tx
        .select({ id: checkSchedules.id })
        .from(checkSchedules)
        .where(inArray(checkSchedules.checkId, checkIds))
    ).map((schedule) => schedule.id);

    await tx
      .delete(checkRecords)
      .where(inArray(checkRecords.checkVersionId, versionIds));
    await tx
      .delete(checkOccurrences)
      .where(inArray(checkOccurrences.checkVersionId, versionIds));
    if (scheduleIds.length > 0) {
      await tx
        .delete(checkSchedules)
        .where(inArray(checkSchedules.id, scheduleIds));
    }
    await tx
      .delete(checkVersions)
      .where(inArray(checkVersions.checkId, checkIds));
    await tx.delete(checks).where(inArray(checks.id, checkIds));
  }

  const parentNames = SEED_TARGETS.filter((target) => !target.parent).map(
    (target) => target.name,
  );
  const parents = await tx
    .select({ id: targets.id })
    .from(targets)
    .where(
      and(
        eq(targets.locationId, locationId),
        isNull(targets.parentId),
        inArray(targets.name, parentNames),
      ),
    );
  const parentIds = parents.map((target) => target.id);
  const childNames = SEED_TARGETS.filter((target) => target.parent).map(
    (target) => target.name,
  );

  if (parentIds.length > 0) {
    await tx
      .delete(targets)
      .where(
        and(
          eq(targets.locationId, locationId),
          inArray(targets.parentId, parentIds),
          inArray(targets.name, childNames),
        ),
      );
    await tx.delete(targets).where(inArray(targets.id, parentIds));
  }

  const staffPattern = seedStaffEmailPattern(organizationId);
  const staffIds = (
    await tx
      .select({ id: users.id })
      .from(users)
      .where(like(users.email, staffPattern))
  ).map((user) => user.id);

  if (staffIds.length > 0) {
    await tx
      .delete(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          inArray(organizationMemberships.userId, staffIds),
        ),
      );
    await tx.delete(users).where(
      and(
        inArray(users.id, staffIds),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(organizationMemberships)
            .where(eq(organizationMemberships.userId, users.id)),
        ),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(checkRecords)
            .where(
              or(
                eq(checkRecords.createdByUserId, users.id),
                eq(checkRecords.recordedByUserId, users.id),
                eq(checkRecords.voidedByUserId, users.id),
              ),
            ),
        ),
      ),
    );
  }
}

async function seedStaff(
  tx: DbTransaction,
  organizationId: string,
  locationId: string,
): Promise<Recorder[]> {
  const emails = SEED_STAFF.map((staff) =>
    seedStaffEmail(staff.slug, organizationId),
  );

  await tx
    .insert(users)
    .values(
      SEED_STAFF.map((staff, index) => ({
        firstName: staff.firstName,
        lastName: staff.lastName,
        email: emails[index],
      })),
    )
    .onConflictDoNothing();

  const staffUsers = await tx
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(users)
    .where(inArray(users.email, emails));

  const memberships = await tx
    .insert(organizationMemberships)
    .values(
      staffUsers.map((user) => ({
        organizationId,
        userId: user.id,
        role: ORG_ROLE.EMPLOYEE,
        status: MEMBERSHIP_STATUS.DRAFT,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: organizationMemberships.id });

  if (memberships.length > 0) {
    await tx
      .insert(organizationMemberLocations)
      .values(
        memberships.map((membership) => ({
          membershipId: membership.id,
          locationId,
          organizationId,
        })),
      )
      .onConflictDoNothing();
  }

  return staffUsers.map((user) => ({
    userId: user.id,
    name: `${user.firstName} ${user.lastName}`,
  }));
}

async function findActiveMembers(
  tx: DbTransaction,
  organizationId: string,
): Promise<Recorder[]> {
  const rows = await tx
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(organizationMemberships)
    .innerJoin(users, eq(users.id, organizationMemberships.userId))
    .where(
      and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.status, MEMBERSHIP_STATUS.ACTIVE),
        isNull(organizationMemberships.deletedAt),
        isNull(users.deletedAt),
      ),
    );

  return rows.map((user) => ({
    userId: user.id,
    name: `${user.firstName} ${user.lastName}`,
  }));
}

async function seedTargets(
  tx: DbTransaction,
  locationId: string,
  createdAt: Temporal.Instant,
): Promise<Map<string, SeededTarget>> {
  const seeded = new Map<string, SeededTarget>();
  const parentsFirst = [
    ...SEED_TARGETS.filter((target) => !target.parent),
    ...SEED_TARGETS.filter((target) => target.parent),
  ];

  for (const target of parentsFirst) {
    const parent = target.parent ? seeded.get(target.parent) : undefined;
    const [row] = await tx
      .insert(targets)
      .values({
        locationId,
        kind: target.kind,
        name: target.name,
        parentId: parent?.id ?? null,
        limits: target.limits ?? {},
        createdAt,
        updatedAt: createdAt,
      })
      .returning({ id: targets.id });
    seeded.set(target.key, {
      ...target,
      id: row.id,
      area: targetArea(
        { id: row.id, name: target.name, kind: target.kind },
        parent ? { id: parent.id, name: parent.name } : null,
      ),
    });
  }

  return seeded;
}

async function seedChecks(
  tx: DbTransaction,
  catalog: SeedCatalog,
  locationId: string,
  baseline: { date: string; instant: Temporal.Instant },
  today: string,
  timeZone: string,
): Promise<Map<string, SeededCheck>> {
  const seeded = new Map<string, SeededCheck>();

  for (const check of catalog.checks) {
    const [row] = await tx
      .insert(checks)
      .values({
        locationId,
        name: check.name,
        category: check.category,
        appliesTo: check.appliesTo,
        onDemand: check.onDemand,
        createdAt: baseline.instant,
        updatedAt: baseline.instant,
      })
      .returning({ id: checks.id });

    const seededVersions: SeededVersion[] = [];
    for (const [index, version] of check.versions.entries()) {
      const effectiveFrom =
        version.publishedDaysAgo === null
          ? baseline.date
          : addCalendarDays(today, -version.publishedDaysAgo);
      const createdAt =
        version.publishedDaysAgo === null
          ? baseline.instant
          : wallClockToInstant(effectiveFrom, "06:00", timeZone);
      const [versionRow] = await tx
        .insert(checkVersions)
        .values({
          checkId: row.id,
          locationId,
          version: index + 1,
          definition: version.definition,
          createdAt,
        })
        .returning({ id: checkVersions.id });
      seededVersions.push({
        id: versionRow.id,
        definition: version.definition,
        effectiveFrom,
      });
    }

    seeded.set(check.key, { ...check, id: row.id, seededVersions });
  }

  return seeded;
}

function versionOn(check: SeededCheck, date: string): SeededVersion {
  const versions = check.seededVersions.filter(
    (version) => version.effectiveFrom <= date,
  );
  return versions.at(-1) ?? check.seededVersions[0];
}

function buildRecord(params: {
  rng: Rng;
  check: SeededCheck;
  version: SeededVersion;
  locationId: string;
  organizationId: string;
  target: SeededTarget | null;
  resolvedLimits: ResolvedLimits;
  entryDate: string;
  entryTime: string;
  recordedAt: Temporal.Instant;
  recorder: Recorder;
  staffNames: string[];
  employeeName?: string;
  occurrence?: { id: string; checkScheduleId: string };
}): PendingRecord {
  const entry = generateEntry({
    check: params.check,
    definition: params.version.definition,
    resolvedLimits: params.resolvedLimits,
    typicalTemperature: params.target?.typicalTemperature,
    entryDate: params.entryDate,
    staffNames: params.staffNames,
    employeeName: params.employeeName,
    rng: params.rng,
  });

  return {
    definition: params.version.definition,
    row: {
      id: randomUUID(),
      locationId: params.locationId,
      checkScheduleId: params.occurrence?.checkScheduleId ?? null,
      occurrenceId: params.occurrence?.id ?? null,
      title: params.check.name,
      checkVersionId: params.version.id,
      targetId: params.target?.id ?? null,
      targetName: params.target?.name ?? null,
      targetAreaId: params.target?.area?.id ?? null,
      targetAreaName: params.target?.area?.name ?? null,
      resolvedLimits: params.resolvedLimits,
      entryDate: params.entryDate,
      entryTime: params.entryTime,
      values: entry.values,
      result: entry.result,
      createdAt: params.recordedAt,
      createdByUserId: params.recorder.userId,
      recordedAt: params.recordedAt,
      recordedByUserId: params.recorder.userId,
    },
    deviation: entry.corrective
      ? { answers: entry.corrective.answers, note: entry.corrective.note }
      : null,
  };
}

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function timeOf(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function laterThan(
  instant: Temporal.Instant,
  minutes: number,
  cap: Temporal.Instant,
): Temporal.Instant {
  const later = instant.add({ minutes });
  return isAfter(later, cap) ? cap : later;
}

async function writeRecords(
  tx: DbTransaction,
  pending: PendingRecord[],
): Promise<void> {
  const deviations = new Map(
    pending.flatMap((record) =>
      record.deviation ? [[record.row.id, record.deviation] as const] : [],
    ),
  );

  const definitions = new Map(
    pending.map((record) => [record.row.id, record.definition] as const),
  );

  await insertChunked(pending, async (chunk) => {
    const inserted = await tx
      .insert(checkRecords)
      .values(chunk.map((record) => record.row))
      .returning();

    const readings = inserted.flatMap((record) =>
      toReadingRows({
        recordId: record.id,
        locationId: record.locationId,
        targetId: record.targetId,
        recordedAt: record.recordedAt,
        definition: definitions.get(record.id)!,
        values: record.values,
      }),
    );
    if (readings.length > 0)
      await tx.insert(checkRecordReadings).values(readings);

    for (const record of inserted) {
      const deviation = deviations.get(record.id);
      if (!deviation) continue;
      const { row, answers } = toDeviationRows(record.id, deviation);
      const [created] = await tx
        .insert(checkRecordDeviations)
        .values(row)
        .returning({ id: checkRecordDeviations.id });
      if (answers.length > 0) {
        await tx
          .insert(checkRecordDeviationAnswers)
          .values(
            answers.map((answer) => ({ ...answer, deviationId: created.id })),
          );
      }
    }
  });
}

export async function seedOrganization(
  db: Db,
  options: SeedOptions,
): Promise<SeedSummary> {
  const now = options.now ?? currentInstant();

  return db.transaction(async (tx) => {
    const { organization, created } = await findOrCreateOrganization(
      tx,
      options,
    );
    const location = await findSeedLocation(tx, organization.id);
    const timeZone = organization.timezone;
    const rng = createRng(`${organization.id}:${options.days}`);

    if (options.reset) {
      await resetSeed(tx, organization.id, location.id);
    } else {
      const [alreadySeeded] = await tx
        .select({ id: checks.id })
        .from(checks)
        .where(
          and(
            eq(checks.locationId, location.id),
            isNull(checks.archivedAt),
            inArray(checks.name, SEED_CHECK_NAMES),
          ),
        )
        .limit(1);
      if (alreadySeeded) {
        throw new AlreadySeededError(
          "This organization already has seed data; rerun with --reset to replace it",
        );
      }
    }

    const today = zonedDateString(now, timeZone);
    const firstDay = addCalendarDays(today, -options.days);
    const baselineDate = addCalendarDays(firstDay, -1);
    const baseline = {
      date: baselineDate,
      instant: wallClockToInstant(baselineDate, "06:00", timeZone),
    };
    const dates = calendarDateRange(firstDay, options.days + 1);

    const staff = await seedStaff(tx, organization.id, location.id);
    const members = await findActiveMembers(tx, organization.id);
    const recorders = [...staff, ...staff, ...members];
    const staffNames = staff.map((member) => member.name);

    const seededTargets = await seedTargets(tx, location.id, baseline.instant);
    const catalog = SEED_CATALOGS[options.variant];
    const seededChecks = await seedChecks(
      tx,
      catalog,
      location.id,
      baseline,
      today,
      timeZone,
    );

    const scheduleIds: string[] = [];
    const occurrences: (NewCheckOccurrence & { id: string })[] = [];

    for (const schedule of catalog.schedules) {
      const check = seededChecks.get(schedule.check)!;
      const [scheduleRow] = await tx
        .insert(checkSchedules)
        .values({
          locationId: location.id,
          checkId: check.id,
          weekdays: schedule.weekdays,
          scheduledTimes: schedule.times,
          completionOpensBeforeMinutes: catalog.completionOpensBeforeMinutes,
          completionDueAfterMinutes: catalog.completionDueAfterMinutes,
          createdAt: baseline.instant,
          updatedAt: baseline.instant,
        })
        .returning();
      scheduleIds.push(scheduleRow.id);

      const scheduleTargets = schedule.targets.map((key) =>
        seededTargets.get(key)!,
      );
      await tx.insert(checkScheduleTargets).values(
        scheduleTargets.map((target) => ({
          checkScheduleId: scheduleRow.id,
          targetId: target.id,
          locationId: location.id,
        })),
      );

      for (const date of dates) {
        if (!schedule.weekdays.includes(getWeekdayFromDate(date))) continue;
        const version = versionOn(check, date);
        const dayStart = startOfLocalDay(date, timeZone);

        for (const time of sortScheduledTimes(schedule.times)) {
          const scheduledInstant = wallClockToInstant(date, time, timeZone);
          // Today's later slots are left to the app's own reconciliation below.
          if (isAfter(scheduledInstant, now)) continue;

          for (const target of scheduleTargets) {
            occurrences.push({
              id: randomUUID(),
              locationId: location.id,
              checkScheduleId: scheduleRow.id,
              occurrenceDate: date,
              scheduledTime: time,
              availableAt: computeAvailableAt({
                scheduledInstant,
                startOfLocalDay: dayStart,
                completionOpensBeforeMinutes:
                  scheduleRow.completionOpensBeforeMinutes,
              }),
              dueAt: computeDueAt({
                scheduledInstant,
                completionDueAfterMinutes:
                  scheduleRow.completionDueAfterMinutes,
              }),
              title: check.name,
              checkVersionId: version.id,
              targetId: target.id,
              targetName: target.name,
              targetAreaId: target.area?.id ?? null,
              targetAreaName: target.area?.name ?? null,
              resolvedLimits: resolveLimits(
                version.definition,
                target.limits ?? null,
              ),
            });
          }
        }
      }
    }

    await insertChunked(occurrences, (chunk) =>
      tx.insert(checkOccurrences).values(chunk),
    );

    const targetsById = new Map(
      [...seededTargets.values()].map((target) => [target.id, target]),
    );
    const checksByVersionId = new Map(
      [...seededChecks.values()].flatMap((check) =>
        check.seededVersions.map(
          (version) => [version.id, { check, version }] as const,
        ),
      ),
    );

    const pending: PendingRecord[] = [];
    for (const occurrence of occurrences) {
      if (rng() < MISSED_CHECK_RATE) continue;
      const { check, version } = checksByVersionId.get(
        occurrence.checkVersionId,
      )!;
      const scheduledInstant = wallClockToInstant(
        occurrence.occurrenceDate,
        occurrence.scheduledTime,
        timeZone,
      );
      pending.push(
        buildRecord({
          rng,
          check,
          version,
          locationId: location.id,
          organizationId: organization.id,
          target: targetsById.get(occurrence.targetId!) ?? null,
          resolvedLimits: occurrence.resolvedLimits!,
          entryDate: occurrence.occurrenceDate,
          entryTime: occurrence.scheduledTime,
          recordedAt: laterThan(scheduledInstant, randomInt(rng, -10, 40), now),
          recorder: pick(rng, recorders),
          staffNames,
          occurrence: {
            id: occurrence.id,
            checkScheduleId: occurrence.checkScheduleId,
          },
        }),
      );
    }

    let voidedRecords = 0;
    for (const plan of SEED_ON_DEMAND) {
      const check = seededChecks.get(plan.check)!;
      const planTargets = plan.targets.map((key) => seededTargets.get(key)!);
      const [windowStart, windowEnd] = plan.window.map(minutesOf) as [
        number,
        number,
      ];

      for (const date of dates) {
        if (!plan.weekdays.includes(getWeekdayFromDate(date))) continue;
        const version = versionOn(check, date);
        const subjects =
          plan.perDay === "each_staff"
            ? staff.map((member) => member.name)
            : Array.from(
                { length: randomInt(rng, ...plan.perDay) },
                () => undefined,
              );

        for (const employeeName of subjects) {
          const minutes =
            windowStart +
            Math.floor((rng() * (windowEnd - windowStart)) / 5) * 5;
          const entryTime = timeOf(minutes);
          const entryInstant = wallClockToInstant(date, entryTime, timeZone);
          if (isAfter(entryInstant, now)) continue;

          const target = planTargets.length > 0 ? pick(rng, planTargets) : null;
          const record = buildRecord({
            rng,
            check,
            version,
            locationId: location.id,
            organizationId: organization.id,
            target,
            resolvedLimits: resolveLimits(
              version.definition,
              target?.limits ?? null,
            ),
            entryDate: date,
            entryTime,
            recordedAt: laterThan(entryInstant, randomInt(rng, 0, 15), now),
            recorder: pick(rng, recorders),
            staffNames,
            employeeName,
          });
          if (rng() < VOIDED_ON_DEMAND_RATE) {
            record.row.voidedAt = laterThan(record.row.recordedAt, 60, now);
            record.row.voidedByUserId = record.row.recordedByUserId;
            voidedRecords += 1;
          }
          pending.push(record);
        }
      }
    }

    pending.sort((a, b) =>
      Temporal.Instant.compare(a.row.recordedAt, b.row.recordedAt),
    );
    await writeRecords(tx, pending);

    const reconciled = await checkOccurrenceService.reconcileScheduleIds(tx, {
      scheduleIds,
      timeZone,
    });

    return {
      organizationId: organization.id,
      organizationCreated: created,
      location: location.name,
      timeZone,
      firstDay,
      today,
      targets: seededTargets.size,
      checks: seededChecks.size,
      schedules: scheduleIds.length,
      staff: staff.length,
      occurrences: occurrences.length,
      records: pending.length,
      failedRecords: pending.filter((record) => record.row.result === "fail")
        .length,
      voidedRecords,
      upcomingOccurrences: reconciled.created,
    };
  });
}
