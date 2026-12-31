import type { LocationResponse } from "@haccp/shared";
import type { Context } from "hono";
import type { Db } from "../core/db/client.js";
import { InternalError, NotFoundError } from "../core/errors/app-errors.js";
import type { ResolvedTenant } from "../modules/tenant/tenant.service.js";
import type {
  AppEnv,
  AppLocationContext,
  AppMemberContext,
  AppOrganizationContext,
  AppTenantContext,
  LocationScope,
} from "../types.js";

function filterAccessibleLocations(
  tenant: ResolvedTenant,
  assignedLocationIds: string[] | null | undefined,
): LocationResponse[] {
  if (!assignedLocationIds) {
    return tenant.locations;
  }

  return tenant.locations.filter((location) =>
    assignedLocationIds.includes(location.id),
  );
}

export function getTenant(c: Context<AppEnv>): ResolvedTenant {
  const tenant = c.get("tenant");

  if (!tenant) {
    throw new InternalError("Tenant context is not resolved");
  }

  return tenant;
}

export function requireOrgContext(c: Context<AppEnv>) {
  const clerkOrgId = c.get("orgId");
  const tenant = getTenant(c);
  const user = c.get("user");

  if (!clerkOrgId) {
    throw new InternalError("Organization context is not resolved");
  }

  if (!user) {
    throw new NotFoundError("User not found");
  }

  return {
    clerkOrgId,
    organizationId: tenant.organizationId,
    userId: c.get("userId"),
    user,
    userDbId: user.id,
  };
}

export function getDb(c: Context<AppEnv>): Db {
  return c.get("db");
}

export function getCurrentMember(c: Context<AppEnv>): AppMemberContext {
  const membership = c.get("membership");
  const accessibleLocationIds = c.get("assignedLocationIds");

  if (!membership || accessibleLocationIds === undefined) {
    throw new InternalError("Membership context is not resolved");
  }

  return {
    clerkUserId: c.get("userId"),
    membershipId: membership.membershipId,
    accessibleLocationIds,
  };
}

export function getCurrentLocation(c: Context<AppEnv>): AppLocationContext {
  const location = c.get("currentLocation");

  if (!location) {
    throw new InternalError("Current location not resolved for request");
  }

  return location;
}

export function getCurrentOrganization(
  c: Context<AppEnv>,
): AppOrganizationContext {
  return getTenant(c).organization;
}

export function getLocationScope(c: Context<AppEnv>): LocationScope {
  return {
    organizationId: getCurrentOrganization(c).id,
    locationId: getCurrentLocation(c).id,
  };
}

export function getTenantContext(c: Context<AppEnv>): AppTenantContext {
  const tenant = getTenant(c);
  const user = c.get("user");

  return {
    organization: tenant.organization,
    locations: filterAccessibleLocations(tenant, c.get("assignedLocationIds")),
    user: user
      ? {
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          imageUrl: user.imageUrl,
        }
      : undefined,
  };
}
