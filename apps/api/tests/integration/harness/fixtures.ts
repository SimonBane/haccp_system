import {
  currentInstant,
  ORG_ROLE,
  startOfLocalDay,
  type FormDefinition,
  type OrgRole,
} from "@haccp/shared";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../../../src/core/db/client.js";
import {
  checks,
  checkVersions,
  locations,
  organizationMemberLocations,
  organizationMemberships,
  organizations,
  targets,
  checkOccurrences,
  checkSchedules,
  checkScheduleTargets,
  users,
} from "../../../src/core/db/schema/index.js";
import {
  MEMBERSHIP_STATUS,
  type MembershipStatus,
} from "../../../src/core/db/schema/organization-memberships.js";
import { clerkFake } from "./clerk-fake.js";

type SeededLocation = {
  id: string;
  name: string;
  isDefault: boolean;
};

type SeededActor = {
  /** `users.id` — the internal row. */
  userId: string;
  clerkUserId: string;
  email: string;
  membershipId: string;
  role: (typeof ORG_ROLE)[keyof typeof ORG_ROLE];
  /** Empty for admins, who reach every location. */
  locationIds: string[];
};

export type SeededOrg = {
  organizationId: string;
  clerkOrgId: string;
  name: string;
  timeZone: string;
  locations: { main: SeededLocation; annex: SeededLocation };
  admin: SeededActor;
  /** Assigned to `main` only, so "assigned" and "same tenant" can be told apart. */
  employee: SeededActor;
  targets: { fridge: { id: string; name: string } };
  /** Checks of the `main` location. */
  checks: {
    fridgeCheck: { id: string; versionId: string };
    cleaning: { id: string; versionId: string };
  };
  /** A separate check at `annex` named like main's, with its own version and schedule. */
  annexChecks: {
    cleaning: { id: string; versionId: string; checkScheduleId: string };
  };
  schedules: {
    temperature: { id: string; title: string };
    cleaning: { id: string; title: string };
  };
};

export const FRIDGE_FIELD_ID = "temperature";
export const CLEANING_FIELD_ID = "cleaned";

/** 0–5 °C, corrective action required when out of range: the old temperature schedule as a check. */
export const FRIDGE_CHECK_DEFINITION: FormDefinition = {
  fields: [
    {
      id: FRIDGE_FIELD_ID,
      type: "measurement",
      label: "Temperature",
      required: true,
      parameter: "temperature",
      unit: "celsius",
      limits: { min: 0, max: 5 },
    },
  ],
  correctiveAction: "required_on_fail",
};

export const CLEANING_DEFINITION: FormDefinition = {
  fields: [
    {
      id: CLEANING_FIELD_ID,
      type: "checkbox",
      label: "Cleaned",
      required: true,
    },
  ],
  correctiveAction: "required_on_fail",
};

export type TwoTenantWorld = { alpha: SeededOrg; beta: SeededOrg };

const ALL_WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

export type SeedOrganizationOptions = {
  /** Namespaces emails and Clerk ids. */
  slug?: string;
  name?: string;
  timeZone?: string;
  multipleLocationsEnabled?: boolean;
};

/**
 * Seeds one complete tenant and registers it with the Clerk fake. Identifiers are
 * minted per call: `users.email` is unique on lower(email) **globally, not per
 * tenant**, and single-flight keys provisioning by Clerk id in a process-global map.
 */
export async function seedOrganization(
  db: Db,
  options: SeedOrganizationOptions = {},
): Promise<SeededOrg> {
  const slug = options.slug ?? "org";
  const runId = randomUUID().slice(0, 8);
  const clerkOrgId = `org_${slug}_${runId}`;
  const name = options.name ?? `${slug} organization`;
  const timeZone = options.timeZone ?? "Europe/Sofia";

  return db.transaction(async (tx) => {
    const [organization] = await tx
      .insert(organizations)
      .values({
        clerkOrgId,
        name,
        timezone: timeZone,
        multipleLocationsEnabled: options.multipleLocationsEnabled ?? true,
      })
      .returning();

    const organizationId = organization.id;

    // Partial unique index: a second isDefault row in one org is a 23505.
    const insertedLocations = await tx
      .insert(locations)
      .values([
        { organizationId, name: "Main site", isDefault: true },
        { organizationId, name: "Annex", isDefault: false },
      ])
      .returning();

    const main = insertedLocations.find((row) => row.isDefault)!;
    const annex = insertedLocations.find((row) => !row.isDefault)!;

    const adminClerkUserId = `user_${slug}_admin_${runId}`;
    const employeeClerkUserId = `user_${slug}_employee_${runId}`;
    const adminEmail = `admin@${slug}-${runId}.test`;
    const employeeEmail = `employee@${slug}-${runId}.test`;

    const insertedUsers = await tx
      .insert(users)
      .values([
        {
          clerkUserId: adminClerkUserId,
          firstName: "Ada",
          lastName: "Admin",
          email: adminEmail,
        },
        {
          clerkUserId: employeeClerkUserId,
          firstName: "Emil",
          lastName: "Employee",
          email: employeeEmail,
        },
      ])
      .returning();

    const adminUser = insertedUsers.find(
      (row) => row.clerkUserId === adminClerkUserId,
    )!;
    const employeeUser = insertedUsers.find(
      (row) => row.clerkUserId === employeeClerkUserId,
    )!;

    const insertedMemberships = await tx
      .insert(organizationMemberships)
      .values([
        {
          organizationId,
          userId: adminUser.id,
          role: ORG_ROLE.ADMIN,
          status: MEMBERSHIP_STATUS.ACTIVE,
        },
        {
          organizationId,
          userId: employeeUser.id,
          role: ORG_ROLE.EMPLOYEE,
          status: MEMBERSHIP_STATUS.ACTIVE,
        },
      ])
      .returning();

    const adminMembership = insertedMemberships.find(
      (row) => row.userId === adminUser.id,
    )!;
    const employeeMembership = insertedMemberships.find(
      (row) => row.userId === employeeUser.id,
    )!;

    // Only the employee is assigned; admins carry [], read as "every location".
    await tx.insert(organizationMemberLocations).values({
      membershipId: employeeMembership.id,
      locationId: main.id,
      organizationId,
    });

    const [fridge] = await tx
      .insert(targets)
      .values({
        locationId: main.id,
        kind: "equipment",
        name: "Fridge 1",
      })
      .returning();

    const insertedChecks = await tx
      .insert(checks)
      .values([
        {
          locationId: main.id,
          name: "Fridge check",
          category: "temperature",
          appliesTo: "per_item",
        },
        {
          locationId: main.id,
          name: "Cleaning",
          category: "cleaning",
          appliesTo: "location",
        },
        {
          locationId: annex.id,
          name: "Cleaning",
          category: "cleaning",
          appliesTo: "location",
        },
      ])
      .returning();
    const fridgeCheck = insertedChecks.find(
      (row) => row.category === "temperature",
    )!;
    const cleaningCheck = insertedChecks.find(
      (row) => row.category === "cleaning" && row.locationId === main.id,
    )!;
    const annexCleaningCheck = insertedChecks.find(
      (row) => row.locationId === annex.id,
    )!;

    const insertedVersions = await tx
      .insert(checkVersions)
      .values([
        {
          checkId: fridgeCheck.id,
          locationId: main.id,
          version: 1,
          definition: FRIDGE_CHECK_DEFINITION,
        },
        {
          checkId: cleaningCheck.id,
          locationId: main.id,
          version: 1,
          definition: CLEANING_DEFINITION,
        },
        {
          checkId: annexCleaningCheck.id,
          locationId: annex.id,
          version: 1,
          definition: CLEANING_DEFINITION,
        },
      ])
      .returning();
    const annexCleaningVersion = insertedVersions.find(
      (row) => row.checkId === annexCleaningCheck.id,
    )!;
    const fridgeVersion = insertedVersions.find(
      (row) => row.checkId === fridgeCheck.id,
    )!;
    const cleaningVersion = insertedVersions.find(
      (row) => row.checkId === cleaningCheck.id,
    )!;

    const insertedSchedules = await tx
      .insert(checkSchedules)
      .values([
        {
          locationId: main.id,
          checkId: fridgeCheck.id,
          weekdays: ALL_WEEKDAYS,
          scheduledTimes: ["08:00"],
        },
        {
          locationId: main.id,
          checkId: cleaningCheck.id,
          weekdays: ALL_WEEKDAYS,
          scheduledTimes: ["09:00"],
        },
        {
          locationId: annex.id,
          checkId: annexCleaningCheck.id,
          weekdays: ALL_WEEKDAYS,
          scheduledTimes: ["09:00"],
        },
      ])
      .returning();
    const annexCleaningSchedule = insertedSchedules.find(
      (row) => row.checkId === annexCleaningCheck.id,
    )!;

    const temperatureSchedule = insertedSchedules.find(
      (row) => row.checkId === fridgeCheck.id,
    )!;
    const cleaningSchedule = insertedSchedules.find(
      (row) => row.checkId === cleaningCheck.id,
    )!;

    await tx.insert(checkScheduleTargets).values({
      checkScheduleId: temperatureSchedule.id,
      targetId: fridge.id,
      locationId: main.id,
    });

    // Clerk must agree, or a cache miss sends provisioning to the fake and 404s.
    clerkFake.setOrganization(clerkOrgId, { name });
    clerkFake.setUser(adminClerkUserId, {
      firstName: "Ada",
      lastName: "Admin",
      emailAddresses: [
        { id: `idn_${adminClerkUserId}`, emailAddress: adminEmail },
      ],
      primaryEmailAddressId: `idn_${adminClerkUserId}`,
    });
    clerkFake.setUser(employeeClerkUserId, {
      firstName: "Emil",
      lastName: "Employee",
      emailAddresses: [
        { id: `idn_${employeeClerkUserId}`, emailAddress: employeeEmail },
      ],
      primaryEmailAddressId: `idn_${employeeClerkUserId}`,
    });

    return {
      organizationId,
      clerkOrgId,
      name,
      timeZone,
      locations: {
        main: { id: main.id, name: main.name, isDefault: main.isDefault },
        annex: { id: annex.id, name: annex.name, isDefault: annex.isDefault },
      },
      admin: {
        userId: adminUser.id,
        clerkUserId: adminClerkUserId,
        email: adminEmail,
        membershipId: adminMembership.id,
        role: ORG_ROLE.ADMIN,
        locationIds: [],
      },
      employee: {
        userId: employeeUser.id,
        clerkUserId: employeeClerkUserId,
        email: employeeEmail,
        membershipId: employeeMembership.id,
        role: ORG_ROLE.EMPLOYEE,
        locationIds: [main.id],
      },
      targets: { fridge: { id: fridge.id, name: fridge.name } },
      checks: {
        fridgeCheck: { id: fridgeCheck.id, versionId: fridgeVersion.id },
        cleaning: { id: cleaningCheck.id, versionId: cleaningVersion.id },
      },
      annexChecks: {
        cleaning: {
          id: annexCleaningCheck.id,
          versionId: annexCleaningVersion.id,
          checkScheduleId: annexCleaningSchedule.id,
        },
      },
      schedules: {
        temperature: { id: temperatureSchedule.id, title: fridgeCheck.name },
        cleaning: { id: cleaningSchedule.id, title: cleaningCheck.name },
      },
    } satisfies SeededOrg;
  });
}

export type SeedMemberOptions = {
  id?: string;
  /** Without one, the member gets no live messages. */
  clerkUserId?: string;
  role?: OrgRole;
  status?: MembershipStatus;
  /** `main` when left out. */
  locationIds?: string[];
  removed?: boolean;
  userDeleted?: boolean;
};

/** One more member of the organization. Returns the membership's id. */
export async function seedMember(
  db: Db,
  org: SeededOrg,
  {
    id,
    clerkUserId,
    role = ORG_ROLE.EMPLOYEE,
    status = MEMBERSHIP_STATUS.ACTIVE,
    locationIds = [org.locations.main.id],
    removed = false,
    userDeleted = false,
  }: SeedMemberOptions = {},
): Promise<string> {
  const { organizationId } = org;
  const [user] = await db
    .insert(users)
    .values({
      clerkUserId,
      firstName: "Mira",
      lastName: "Member",
      email: `member-${randomUUID()}@seeded.test`,
      deletedAt: userDeleted ? currentInstant() : null,
    })
    .returning();
  const [membership] = await db
    .insert(organizationMemberships)
    .values({
      id,
      organizationId,
      userId: user.id,
      role,
      status,
      deletedAt: removed ? currentInstant() : null,
    })
    .returning();
  if (locationIds.length > 0) {
    await db.insert(organizationMemberLocations).values(
      locationIds.map((locationId) => ({
        membershipId: membership.id,
        locationId,
        organizationId,
      })),
    );
  }
  return membership.id;
}

/** Direct schedule inserts skip reconciliation, so tests mint the stored occurrence themselves. */
export async function seedOccurrence(
  db: Db,
  org: SeededOrg,
  overrides: {
    type: "temperature" | "cleaning";
    locationId?: string;
    occurrenceDate: string;
    scheduledTime?: string;
    availableAt?: Temporal.Instant;
    dueAt?: Temporal.Instant | null;
    title?: string;
  },
): Promise<string> {
  const locationId = overrides.locationId ?? org.locations.main.id;
  const scheduledTime = overrides.scheduledTime ?? "08:00";
  const isTemperature = overrides.type === "temperature";

  const [row] = await db
    .insert(checkOccurrences)
    .values({
      locationId,
      checkScheduleId: isTemperature
        ? org.schedules.temperature.id
        : org.schedules.cleaning.id,
      occurrenceDate: overrides.occurrenceDate,
      scheduledTime,
      availableAt:
        overrides.availableAt ??
        startOfLocalDay(overrides.occurrenceDate, org.timeZone),
      dueAt:
        overrides.dueAt === undefined
          ? Temporal.Instant.from(
              `${overrides.occurrenceDate}T${scheduledTime}:00Z`,
            )
          : overrides.dueAt,
      title:
        overrides.title ??
        (isTemperature
          ? org.schedules.temperature.title
          : org.schedules.cleaning.title),
      checkVersionId: isTemperature
        ? org.checks.fridgeCheck.versionId
        : org.checks.cleaning.versionId,
      targetId: isTemperature ? org.targets.fridge.id : null,
      targetName: isTemperature ? org.targets.fridge.name : null,
      resolvedLimits: isTemperature
        ? { [FRIDGE_FIELD_ID]: { min: 0, max: 5 } }
        : {},
    })
    .returning({ id: checkOccurrences.id });

  return row.id;
}

/**
 * Two complete, unrelated tenants — the starting point for cross-tenant assertions.
 * With one tenant, "it worked" and "it was scoped" look identical.
 */
export async function seedTwoTenants(db: Db): Promise<TwoTenantWorld> {
  const alpha = await seedOrganization(db, {
    slug: "alpha",
    name: "Alpha Foods",
  });
  const beta = await seedOrganization(db, {
    slug: "beta",
    name: "Beta Catering",
  });

  return { alpha, beta };
}

/** A record's own context, copied from its occurrence as the record service does. */
export async function recordContextFor(db: Db, occurrenceId: string) {
  const [occurrence] = await db
    .select()
    .from(checkOccurrences)
    .where(eq(checkOccurrences.id, occurrenceId));

  if (!occurrence) {
    throw new Error(`No occurrence ${occurrenceId} to record against`);
  }

  return {
    locationId: occurrence.locationId,
    checkScheduleId: occurrence.checkScheduleId,
    occurrenceId: occurrence.id,
    title: occurrence.title,
    checkVersionId: occurrence.checkVersionId,
    targetId: occurrence.targetId,
    targetName: occurrence.targetName,
    targetAreaId: occurrence.targetAreaId,
    targetAreaName: occurrence.targetAreaName,
    resolvedLimits: occurrence.resolvedLimits,
    entryDate: occurrence.occurrenceDate,
    entryTime: occurrence.scheduledTime,
  };
}
