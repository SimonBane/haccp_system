import { clerkClient } from "../../core/auth/clerk-client.js";
import { withClerkTimeout } from "../../core/auth/clerk-errors.js";
import type { Db } from "../../core/db/client.js";
import { provisioningService } from "../../modules/provisioning/provisioning.service.js";
import {
  tenantService,
  toTenantContext,
} from "../../modules/tenant/tenant.service.js";
import type { SeedVariant } from "../seed/catalog.js";
import { AlreadySeededError, seedOrganization } from "../seed/seed.js";

export const CLERK_PAGE_SIZE = 100;

type RestoreSeedOptions = {
  days: number;
  variant: SeedVariant;
  reset: boolean;
};

export type RestoreOptions = {
  /** Seed every restored organization; null restores identity only. */
  seed: RestoreSeedOptions | null;
  now?: Temporal.Instant;
};

export type RestoredOrganization = {
  clerkOrgId: string;
  name: string;
  members: number;
  /** Clerk user ids that could not be provisioned, with the reason. */
  skippedMembers: { clerkUserId: string; reason: string }[];
  seed: "seeded" | "already seeded" | "not requested" | "failed";
  /** Set when the organization itself could not be restored or seeded. */
  error: string | null;
};

type Page<T> = { data: T[]; totalCount: number };

export async function listAllPages<T>(
  fetchPage: (page: { limit: number; offset: number }) => Promise<Page<T>>,
): Promise<T[]> {
  const items: T[] = [];

  for (;;) {
    const { data, totalCount } = await withClerkTimeout(
      fetchPage({ limit: CLERK_PAGE_SIZE, offset: items.length }),
    );
    items.push(...data);
    if (data.length === 0 || items.length >= totalCount) return items;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function restoreMembers(
  db: Db,
  clerkOrgId: string,
  tenant: ReturnType<typeof toTenantContext>,
): Promise<Pick<RestoredOrganization, "members" | "skippedMembers">> {
  const memberships = await listAllPages((page) =>
    clerkClient.organizations.getOrganizationMembershipList({
      organizationId: clerkOrgId,
      ...page,
    }),
  );

  let members = 0;
  const skippedMembers: RestoredOrganization["skippedMembers"] = [];

  for (const membership of memberships) {
    const clerkUserId = membership.publicUserData?.userId;
    if (!clerkUserId) continue;

    try {
      await provisioningService.ensureMembership(db, {
        tenant,
        clerkUserId,
        orgRole: membership.role,
      });
      members += 1;
    } catch (error) {
      skippedMembers.push({ clerkUserId, reason: errorMessage(error) });
    }
  }

  return { members, skippedMembers };
}

async function seedRestored(
  db: Db,
  clerkOrgId: string,
  name: string,
  options: RestoreOptions,
): Promise<RestoredOrganization["seed"]> {
  if (!options.seed) return "not requested";

  try {
    await seedOrganization(db, {
      clerkOrgId,
      organizationName: name,
      ...options.seed,
      ...(options.now ? { now: options.now } : {}),
    });
  } catch (error) {
    if (error instanceof AlreadySeededError) return "already seeded";
    throw error;
  }

  return "seeded";
}

/** Rebuilds organizations, users and memberships from Clerk via the request path's provisioning; safe to rerun. */
export async function restoreFromClerk(
  db: Db,
  options: RestoreOptions,
): Promise<RestoredOrganization[]> {
  const organizations = await listAllPages((page) =>
    clerkClient.organizations.getOrganizationList(page),
  );
  const restored: RestoredOrganization[] = [];

  for (const organization of organizations) {
    const result: RestoredOrganization = {
      clerkOrgId: organization.id,
      name: organization.name,
      members: 0,
      skippedMembers: [],
      seed: options.seed ? "failed" : "not requested",
      error: null,
    };

    try {
      const blob = await tenantService.provisionTenant(db, organization.id, {
        name: organization.name,
        imageUrl: organization.imageUrl ?? "",
        hasImage: organization.hasImage ?? false,
      });
      Object.assign(
        result,
        await restoreMembers(db, organization.id, toTenantContext(blob)),
      );
      result.seed = await seedRestored(
        db,
        organization.id,
        organization.name,
        options,
      );
    } catch (error) {
      result.error = errorMessage(error);
    }

    restored.push(result);
  }

  return restored;
}
