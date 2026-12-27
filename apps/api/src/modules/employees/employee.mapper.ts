import type { EmployeeResponse, LocationResponse } from "@haccp/shared";
import { normalizeOrgRole, instantToIso } from "@haccp/shared";
import type { OrganizationMembership } from "../../core/db/schema/organization-memberships.js";
import type { User } from "../../core/db/schema/users.js";
import { toUserResponse } from "../users/user.mapper.js";

export type EmployeeDetail = {
  membership: OrganizationMembership;
  user: User;
  locationIds: string[];
};

export function normalizePosition(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function toEmployeeResponse(params: {
  membership: OrganizationMembership;
  user: User;
  locationIds: string[];
  locations: LocationResponse[];
}): EmployeeResponse {
  const { membership, user, locationIds, locations } = params;
  const userResponse = toUserResponse(user);

  return {
    id: membership.id,
    email: userResponse.email,
    position: membership.position ?? null,
    firstName: userResponse.firstName,
    lastName: userResponse.lastName,
    role: normalizeOrgRole(membership.role),
    status: membership.status as EmployeeResponse["status"],
    locationIds,
    locations,
    invitedAt: membership.invitedAt ? instantToIso(membership.invitedAt) : null,
    user: userResponse,
    createdAt: instantToIso(membership.createdAt),
    updatedAt: instantToIso(membership.updatedAt),
  };
}

export function mapLocationResponses(
  allLocations: LocationResponse[],
  locationIds: string[],
): LocationResponse[] {
  const locationMap = new Map(
    allLocations.map((location) => [location.id, location]),
  );

  return locationIds
    .map((id) => locationMap.get(id))
    .filter((location): location is LocationResponse => Boolean(location));
}

export function buildEmployeeResponseFromDetail(
  detail: EmployeeDetail,
  allLocations: LocationResponse[],
  overrides?: {
    membership?: Partial<EmployeeDetail["membership"]>;
    user?: Partial<EmployeeDetail["user"]>;
    locationIds?: string[];
  },
): EmployeeResponse {
  return toEmployeeResponse({
    membership: { ...detail.membership, ...overrides?.membership },
    user: { ...detail.user, ...overrides?.user },
    locationIds: overrides?.locationIds ?? detail.locationIds,
    locations: mapLocationResponses(
      allLocations,
      overrides?.locationIds ?? detail.locationIds,
    ),
  });
}
