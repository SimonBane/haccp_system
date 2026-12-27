import { ORG_ROLE } from "@haccp/shared";
import {
  and,
  eq,
  exists,
  inArray,
  isNull,
  ne,
  or,
  type Column,
} from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import {
  organizationMemberLocations,
  organizationMemberships,
  organizations,
  users,
} from "../../core/db/schema/index.js";
import { MEMBERSHIP_STATUS } from "../../core/db/schema/organization-memberships.js";

/** At least one of the two: with neither, the whole organization would match. */
export type RecipientSelector =
  /** A location means its admins and the employees assigned there. */
  | { locationId: string; membershipIds?: string[] }
  | { membershipIds: string[]; locationId?: never };

export type RecipientFilter = RecipientSelector & {
  organizationId: string;
  exceptUserId?: string;
};

export type Recipient = {
  membershipId: string;
  userId: string;
  clerkUserId: string | null;
};

/** For a query that joins the membership with its user and organization. */
export function isActiveMember() {
  return and(
    eq(organizationMemberships.status, MEMBERSHIP_STATUS.ACTIVE),
    isNull(organizationMemberships.deletedAt),
    isNull(users.deletedAt),
    isNull(organizations.deletedAt),
  );
}

/** For a query on memberships. */
export function hasAccessTo(db: DbClient, locationId: string | Column) {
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
    if (membershipIds?.length === 0) return [];

    // Overlapping sends must insert in one order, or their unique keys deadlock.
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
          isActiveMember(),
          locationId ? hasAccessTo(db, locationId) : undefined,
          membershipIds
            ? inArray(organizationMemberships.id, membershipIds)
            : undefined,
          exceptUserId ? ne(users.id, exceptUserId) : undefined,
        ),
      )
      .orderBy(organizationMemberships.id);
  },
};
