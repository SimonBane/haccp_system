import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import { checkVersions } from "../../core/db/schema/check-versions.js";
import { checks } from "../../core/db/schema/checks.js";
import { checkSchedules } from "../../core/db/schema/check-schedules.js";
import { checkOccurrences } from "../../core/db/schema/check-occurrences.js";
import { currentInstant } from "@haccp/shared";

type CheckRow = typeof checks.$inferSelect;
export type CheckVersionRow = typeof checkVersions.$inferSelect;

export type CheckWithLatestVersion = {
  check: CheckRow;
  latestVersion: CheckVersionRow;
};

async function findLatestVersions(
  db: DbClient,
  checkIds: string[],
): Promise<Map<string, CheckVersionRow>> {
  if (checkIds.length === 0) return new Map();

  const rows = await db
    .selectDistinctOn([checkVersions.checkId])
    .from(checkVersions)
    .where(inArray(checkVersions.checkId, checkIds))
    .orderBy(checkVersions.checkId, desc(checkVersions.version));

  return new Map(rows.map((row) => [row.checkId, row]));
}

function withLatest(
  rows: CheckRow[],
  latest: Map<string, CheckVersionRow>,
): CheckWithLatestVersion[] {
  return rows.flatMap((check) => {
    const latestVersion = latest.get(check.id);
    return latestVersion ? [{ check, latestVersion }] : [];
  });
}

export type CheckVersionSummaryRow = {
  version: CheckVersionRow;
  checkName: string;
  category: string;
  appliesTo: string;
  onDemand: boolean;
};

export const checkRepository = {
  /** For deleting a location with no records: its schedules' item links go with them. */
  async deleteAllAtLocation(db: DbClient, locationId: string): Promise<void> {
    await db
      .delete(checkOccurrences)
      .where(eq(checkOccurrences.locationId, locationId));
    await db
      .delete(checkSchedules)
      .where(eq(checkSchedules.locationId, locationId));
    await db
      .delete(checkVersions)
      .where(eq(checkVersions.locationId, locationId));
    await db.delete(checks).where(eq(checks.locationId, locationId));
  },

  /** Versions in use by occurrences resolve here even after their check is archived. */
  async findVersionSummariesByIds(
    db: DbClient,
    versionIds: string[],
  ): Promise<CheckVersionSummaryRow[]> {
    if (versionIds.length === 0) return [];

    return db
      .select({
        version: checkVersions,
        checkName: checks.name,
        category: checks.category,
        appliesTo: checks.appliesTo,
        onDemand: checks.onDemand,
      })
      .from(checkVersions)
      .innerJoin(checks, eq(checks.id, checkVersions.checkId))
      .where(inArray(checkVersions.id, versionIds));
  },

  async findManyActiveWithLatestVersion(
    db: DbClient,
    locationId: string,
  ): Promise<CheckWithLatestVersion[]> {
    const rows = await db
      .select()
      .from(checks)
      .where(and(eq(checks.locationId, locationId), isNull(checks.archivedAt)))
      .orderBy(asc(checks.name));

    return withLatest(
      rows,
      await findLatestVersions(
        db,
        rows.map((row) => row.id),
      ),
    );
  },

  async findManyActiveOnDemandWithLatestVersion(
    db: DbClient,
    locationId: string,
  ): Promise<CheckWithLatestVersion[]> {
    const rows = await db
      .select()
      .from(checks)
      .where(
        and(
          eq(checks.locationId, locationId),
          eq(checks.onDemand, true),
          isNull(checks.archivedAt),
        ),
      )
      .orderBy(asc(checks.name));

    return withLatest(
      rows,
      await findLatestVersions(
        db,
        rows.map((row) => row.id),
      ),
    );
  },

  /** `lock` takes a row lock on the check so concurrent saves number their versions in turn. */
  async findActiveWithLatestVersion(
    db: DbClient,
    locationId: string,
    checkId: string,
    options: { lock?: boolean } = {},
  ): Promise<CheckWithLatestVersion | null> {
    const query = db
      .select()
      .from(checks)
      .where(
        and(
          eq(checks.id, checkId),
          eq(checks.locationId, locationId),
          isNull(checks.archivedAt),
        ),
      )
      .limit(1);

    const [check] = options.lock ? await query.for("update") : await query;
    if (!check) return null;

    const [result] = withLatest(
      [check],
      await findLatestVersions(db, [check.id]),
    );
    return result ?? null;
  },

  async insertCheck(db: DbClient, data: typeof checks.$inferInsert) {
    const [created] = await db.insert(checks).values(data).returning();
    return created ?? null;
  },

  async insertVersion(db: DbClient, data: typeof checkVersions.$inferInsert) {
    const [created] = await db.insert(checkVersions).values(data).returning();
    return created ?? null;
  },

  async updateActive(
    db: DbClient,
    locationId: string,
    checkId: string,
    updates: Partial<typeof checks.$inferInsert>,
  ) {
    const [updated] = await db
      .update(checks)
      .set(updates)
      .where(
        and(
          eq(checks.id, checkId),
          eq(checks.locationId, locationId),
          isNull(checks.archivedAt),
        ),
      )
      .returning({ id: checks.id });

    return updated ?? null;
  },

  async archiveActive(
    db: DbClient,
    locationId: string,
    checkId: string,
  ): Promise<boolean> {
    const [archived] = await db
      .update(checks)
      .set({ archivedAt: currentInstant() })
      .where(
        and(
          eq(checks.id, checkId),
          eq(checks.locationId, locationId),
          isNull(checks.archivedAt),
        ),
      )
      .returning({ id: checks.id });

    return Boolean(archived);
  },

  /** Retires every schedule of the check; returns their ids to reconcile. */
  async archiveActiveSchedulesByCheck(
    db: DbClient,
    checkId: string,
  ): Promise<string[]> {
    const rows = await db
      .update(checkSchedules)
      .set({ archivedAt: currentInstant() })
      .where(
        and(
          eq(checkSchedules.checkId, checkId),
          isNull(checkSchedules.archivedAt),
        ),
      )
      .returning({ id: checkSchedules.id });

    return rows.map((row) => row.id);
  },

  async findActiveScheduleIdsByCheck(
    db: DbClient,
    checkId: string,
  ): Promise<string[]> {
    const rows = await db
      .select({ id: checkSchedules.id })
      .from(checkSchedules)
      .where(
        and(
          eq(checkSchedules.checkId, checkId),
          isNull(checkSchedules.archivedAt),
        ),
      );

    return rows.map((row) => row.id);
  },
};
