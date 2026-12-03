import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations.js";
import { users } from "./users.js";

export const MEMBERSHIP_STATUS = {
  DRAFT: "draft",
  INVITED: "invited",
  ACTIVE: "active",
} as const;

export type MembershipStatus =
  (typeof MEMBERSHIP_STATUS)[keyof typeof MEMBERSHIP_STATUS];

export const organizationMemberships = pgTable(
  "organization_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    role: text("role").notNull(),
    status: text("status").notNull(),
    clerkInvitationId: text("clerk_invitation_id"),
    invitedAt: timestamp("invited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("organization_memberships_org_user_unique").on(
      table.organizationId,
      table.userId,
    ),
    unique("organization_memberships_id_organization_id_unique").on(
      table.id,
      table.organizationId,
    ),
    // Covers org filter + deleted_at + created_at order. status and clerk_invitation_id are unindexed on purpose.
    index("organization_memberships_org_active_created_idx")
      .on(table.organizationId, table.createdAt)
      .where(sql`${table.deletedAt} is null`),
    // Same values as ORG_ROLE in @haccp/shared; writes go through safeNormalizeOrgRole.
    check(
      "organization_memberships_role_valid",
      sql`${table.role} IN ('org:admin', 'org:employee')`,
    ),
    check(
      "organization_memberships_status_valid",
      sql`${table.status} IN ('draft', 'invited', 'active')`,
    ),
  ],
).enableRLS();

export type OrganizationMembership =
  typeof organizationMemberships.$inferSelect;
export type NewOrganizationMembership =
  typeof organizationMemberships.$inferInsert;
