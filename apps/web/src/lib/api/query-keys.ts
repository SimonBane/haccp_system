export const queryKeys = {
  today: (locationId: string, date: string) =>
    ["today", locationId, date] as const,
  todayByLocation: (locationId: string) => ["today", locationId] as const,
  /** A mutation key: every save on Today, so reloads can wait for them. */
  todaySaves: (locationId: string) => ["today", locationId, "saves"] as const,
  targets: (locationId: string) => ["targets", locationId] as const,
  checks: (locationId: string) => ["checks", locationId] as const,
  /** Under the list's key, so whatever reloads the list reloads an open check too. */
  check: (locationId: string, checkId: string) =>
    ["checks", locationId, "check", checkId] as const,
  /** Invalidation root: covers every cached range, page, sort and filter variant. */
  records: (locationId: string) => ["records", locationId] as const,
  /** The desktop grid's key root; the range is part of its scope. */
  recordsGrid: (locationId: string, dateFrom: string, dateTo: string) =>
    ["records", locationId, "grid", dateFrom, dateTo] as const,
  /** The phone list: the list query without the page, in canonical order. */
  recordsList: (locationId: string, query: string) =>
    ["records", locationId, "list", query] as const,
  recordsFilterOptions: (locationId: string) =>
    ["records", locationId, "filters"] as const,
  /** `query` is the print dialog's canonical query string: period plus the grid's filters. */
  recordsJournals: (locationId: string, query: string) =>
    ["records", locationId, "journals", query] as const,
  // Org-scoped so switching Clerk org cannot serve the previous org's cache.
  locations: (organizationId: string) => ["locations", organizationId] as const,
  employees: (organizationId: string) => ["employees", organizationId] as const,
  // Person-scoped too: the cache survives signing out, and a tablet is shared.
  notifications: (organizationId: string, userId: string) =>
    ["notifications", organizationId, userId] as const,
  // The person's, in every organization.
  notificationSettings: (userId: string) =>
    ["notification-settings", userId] as const,
};

export function isLocationScopedQueryKey(
  queryKey: readonly unknown[],
): boolean {
  const root = queryKey[0];
  return (
    root === "today" ||
    root === "targets" ||
    root === "checks" ||
    root === "records"
  );
}
