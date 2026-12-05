import { ORG_ROLE } from "@haccp/shared";
import { asc, eq, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  forms,
  locations,
  organizationMemberLocations,
  organizationMemberships,
  organizations,
  taskRecords,
  users,
} from "../../src/core/db/schema/index.js";
import { restoreFromClerk } from "../../src/scripts/restore/restore.js";
import { SEED_VARIANT } from "../../src/scripts/seed/catalog.js";
import { clerkFake } from "./harness/clerk-fake.js";
import { truncateAll } from "./harness/db.js";
import { apiRequest } from "./harness/request.js";

/** `db:restore` after the database is recreated: every Clerk org and member comes back, then can be seeded. */
describe("restoring organizations and users from Clerk", () => {
  const suffix = () => Math.random().toString(36).slice(2, 10);
  let kitchen: string;
  let bakery: string;
  let admin: string;
  let cook: string;

  beforeEach(() => {
    kitchen = `org_kitchen_${suffix()}`;
    bakery = `org_bakery_${suffix()}`;
    admin = `user_admin_${suffix()}`;
    cook = `user_cook_${suffix()}`;

    clerkFake.setOrganization(kitchen, { name: "Kitchen" });
    clerkFake.setOrganization(bakery, { name: "Bakery" });
    clerkFake.setUser(admin, { firstName: "Ada", lastName: "Admin" });
    clerkFake.setUser(cook, { firstName: "Cole", lastName: "Cook" });
    clerkFake.setMembership(kitchen, admin, ORG_ROLE.ADMIN);
    clerkFake.setMembership(kitchen, cook, "org:member");
    clerkFake.setMembership(bakery, admin, ORG_ROLE.ADMIN);
  });

  async function membershipsOf(clerkOrgId: string) {
    return db
      .select({
        clerkUserId: users.clerkUserId,
        role: organizationMemberships.role,
        status: organizationMemberships.status,
        membershipId: organizationMemberships.id,
      })
      .from(organizationMemberships)
      .innerJoin(users, eq(users.id, organizationMemberships.userId))
      .innerJoin(
        organizations,
        eq(organizations.id, organizationMemberships.organizationId),
      )
      .where(eq(organizations.clerkOrgId, clerkOrgId))
      .orderBy(asc(users.clerkUserId));
  }

  it("recreates every organization with a default location, its users and their roles", async () => {
    const restored = await restoreFromClerk(db, { seed: null });

    expect(restored).toHaveLength(2);
    for (const organization of restored) {
      expect(organization).toMatchObject({
        skippedMembers: [],
        seed: "not requested",
        error: null,
      });
    }

    const rows = await db
      .select({
        clerkOrgId: organizations.clerkOrgId,
        name: organizations.name,
      })
      .from(organizations)
      .orderBy(asc(organizations.name));
    expect(rows).toEqual([
      { clerkOrgId: bakery, name: "Bakery" },
      { clerkOrgId: kitchen, name: "Kitchen" },
    ]);

    const kitchenMembers = await membershipsOf(kitchen);
    expect(kitchenMembers).toEqual([
      expect.objectContaining({
        clerkUserId: admin,
        role: ORG_ROLE.ADMIN,
        status: "active",
      }),
      expect.objectContaining({
        clerkUserId: cook,
        role: ORG_ROLE.EMPLOYEE,
        status: "active",
      }),
    ]);

    // An employee with no assignment could not reach any location.
    const cookAssignments = await db
      .select({ locationId: organizationMemberLocations.locationId })
      .from(organizationMemberLocations)
      .where(
        eq(
          organizationMemberLocations.membershipId,
          kitchenMembers[1]!.membershipId,
        ),
      );
    expect(cookAssignments).toHaveLength(1);

    expect(await db.$count(users)).toBe(2);
  });

  it("adds nothing when run twice", async () => {
    await restoreFromClerk(db, { seed: null });
    await restoreFromClerk(db, { seed: null });

    expect(await db.$count(organizations)).toBe(2);
    expect(await db.$count(locations)).toBe(2);
    expect(await db.$count(users)).toBe(2);
    expect(await db.$count(organizationMemberships)).toBe(3);
  });

  it("serves a member again after the database is recreated under a warm cache", async () => {
    await restoreFromClerk(db, { seed: null });
    const actor = {
      clerkUserId: cook,
      clerkOrgId: kitchen,
      orgRole: "org:member",
    };
    expect((await apiRequest("/tenant/current", { actor })).status).toBe(200);

    // The reset: rows gone, Redis still describing them.
    await truncateAll(db);
    await restoreFromClerk(db, { seed: null });

    const response = await apiRequest("/tenant/current", { actor });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { organization: { id: string } };
    const [organization] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.clerkOrgId, kitchen));
    expect(body.organization.id).toBe(organization!.id);
  });

  it("skips a member Clerk cannot vouch for and restores the rest", async () => {
    const ghost = `user_ghost_${suffix()}`;
    clerkFake.setMembership(kitchen, ghost, "org:member");

    const restored = await restoreFromClerk(db, { seed: null });
    const kitchenResult = restored.find(
      (organization) => organization.clerkOrgId === kitchen,
    )!;

    expect(kitchenResult.members).toBe(2);
    expect(kitchenResult.skippedMembers).toEqual([
      { clerkUserId: ghost, reason: expect.any(String) },
    ]);
    expect(kitchenResult.error).toBeNull();
  });

  it("reports an organization whose members cannot be listed and still restores the others", async () => {
    clerkFake.setMode(
      "organizations.getOrganizationMembershipList",
      "retryable",
    );

    const restored = await restoreFromClerk(db, { seed: null });

    expect(restored).toHaveLength(2);
    for (const organization of restored) {
      expect(organization.error).toEqual(expect.any(String));
    }
    expect(await db.$count(organizations)).toBe(2);
  });

  it("seeds every restored organization once, attributing records to its real members too", async () => {
    const seed = { days: 2, variant: SEED_VARIANT.STANDARD, reset: false };

    const first = await restoreFromClerk(db, { seed });
    expect(first.map((organization) => organization.seed)).toEqual([
      "seeded",
      "seeded",
    ]);

    const seededOrgIds = (
      await db
        .selectDistinct({ organizationId: forms.organizationId })
        .from(forms)
    ).map((row) => row.organizationId);
    expect(seededOrgIds).toHaveLength(2);

    const [adminUser] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.clerkUserId, admin));
    const recorders = await db
      .selectDistinct({ userId: taskRecords.recordedByUserId })
      .from(taskRecords)
      .where(inArray(taskRecords.organizationId, seededOrgIds));
    expect(recorders.map((row) => row.userId)).toContain(adminUser!.id);

    const second = await restoreFromClerk(db, { seed });
    expect(second.map((organization) => organization.seed)).toEqual([
      "already seeded",
      "already seeded",
    ]);
    expect(second.every((organization) => organization.error === null)).toBe(
      true,
    );
  });
});
