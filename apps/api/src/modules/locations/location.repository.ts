import { and, asc, eq, exists, isNull, or } from "drizzle-orm";
import type { Db, DbClient } from "../../core/db/client.js";
import { checkRecords } from "../../core/db/schema/check-records.js";
import { checks } from "../../core/db/schema/checks.js";
import { locations } from "../../core/db/schema/locations.js";
import { targets } from "../../core/db/schema/targets.js";
import { organizations } from "../../core/db/schema/organizations.js";

export const DEFAULT_LOCATION_NAME = "Main site";

export const locationRepository = {
  async findByOrganizationId(db: DbClient, organizationId: string) {
    return db
      .select()
      .from(locations)
      .where(eq(locations.organizationId, organizationId))
      .orderBy(asc(locations.name));
  },

  async findOrganizationContextByLocationId(db: DbClient, locationId: string) {
    const [row] = await db
      .select({
        organizationId: organizations.id,
        timeZone: organizations.timezone,
      })
      .from(locations)
      .innerJoin(organizations, eq(locations.organizationId, organizations.id))
      .where(eq(locations.id, locationId))
      .limit(1);

    return row ?? null;
  },

  async insert(db: DbClient, data: typeof locations.$inferInsert) {
    const [created] = await db.insert(locations).values(data).returning();
    return created ?? null;
  },

  async updateByIdAndOrganization(
    db: Db,
    organizationId: string,
    locationId: string,
    updates: Partial<typeof locations.$inferInsert>,
  ) {
    const [updated] = await db
      .update(locations)
      .set(updates)
      .where(
        and(
          eq(locations.id, locationId),
          eq(locations.organizationId, organizationId),
        ),
      )
      .returning();

    return updated ?? null;
  },

  async clearDefaultForOrganization(db: Db, organizationId: string) {
    await db
      .update(locations)
      .set({ isDefault: false })
      .where(eq(locations.organizationId, organizationId));
  },

  /** What the admin still has to see to: records are history and are never deleted. */
  async hasRecordsOrLiveSetup(
    db: DbClient,
    locationId: string,
  ): Promise<boolean> {
    const [row] = await db
      .select({ id: locations.id })
      .from(locations)
      .where(
        and(
          eq(locations.id, locationId),
          or(
            exists(
              db
                .select({ id: checkRecords.id })
                .from(checkRecords)
                .where(eq(checkRecords.locationId, locationId)),
            ),
            exists(
              db
                .select({ id: checks.id })
                .from(checks)
                .where(
                  and(
                    eq(checks.locationId, locationId),
                    isNull(checks.archivedAt),
                  ),
                ),
            ),
            exists(
              db
                .select({ id: targets.id })
                .from(targets)
                .where(
                  and(
                    eq(targets.locationId, locationId),
                    isNull(targets.archivedAt),
                  ),
                ),
            ),
          ),
        ),
      );
    return row !== undefined;
  },

  async deleteByIdAndOrganization(
    db: DbClient,
    organizationId: string,
    locationId: string,
  ) {
    const [deleted] = await db
      .delete(locations)
      .where(
        and(
          eq(locations.id, locationId),
          eq(locations.organizationId, organizationId),
        ),
      )
      .returning({ id: locations.id });

    return deleted ?? null;
  },
};
