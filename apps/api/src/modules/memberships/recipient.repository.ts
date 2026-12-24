import { ORG_ROLE } from "@haccp/shared";
import { and, eq, exists, inArray, isNull, ne, or } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import {
  organizationMemberLocations,
  organizationMemberships,
  organizations,
  users,
} from "../../core/db/schema/index.js";
import { MEMBERSHIP_STATUS } from "../../core/db/schema/organization-memberships.js";

export type RecipientFilter = {
  organizationId: string;
  /** Admins and the employees assigned there. */
  locationId?: string;
  membershipIds?: string[];
  exceptUserId?: string;
};

export type Recipient = {
  membershipId: string;
  userId: string;
  clerkUserId: string | null;
};

function hasAccessTo(db: DbClient, locationId: string) {
  return or(
    eq(organizationMemberships.role, ORG_ROLE.ADMIN),
    exists(
      db
        .select()
        .from(organizationMemberLocations)
        .where(
          and(
            eq(
              organizationMemberLocations.membershipId,
              organizationMemberships.id,
            ),
            eq(organizationMemberLocations.locationId, locationId),
          ),
        ),
    ),
  );
}

export const recipientRepository = {
  async findActive(
    db: DbClient,
    {
      organizationId,
      locationId,
      membershipIds,
      exceptUserId,
    }: RecipientFilter,
  ): Promise<Recipient[]> {
    // An empty list names nobody; it must never read as "no filter".
    if (membershipIds?.length === 0) return [];

    return db
      .select({
        membershipId: organizationMemberships.id,
        userId: users.id,
        clerkUserId: users.clerkUserId,
      })
      .from(organizationMemberships)
      .innerJoin(users, eq(organizationMemberships.userId, users.id))
      .innerJoin(
        organizations,
        eq(organizationMemberships.organizationId, organizations.id),
      )
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.status, MEMBERSHIP_STATUS.ACTIVE),
          isNull(organizationMemberships.deletedAt),
          isNull(users.deletedAt),
          isNull(organizations.deletedAt),
          locationId ? hasAccessTo(db, locationId) : undefined,
          membershipIds
            ? inArray(organizationMemberships.id, membershipIds)
            : undefined,
          exceptUserId ? ne(users.id, exceptUserId) : undefined,
        ),
      );
  },
};
