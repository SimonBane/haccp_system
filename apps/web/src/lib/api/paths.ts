export function locationScopedPath(
  locationId: string,
  resource:
    | "targets"
    | "checks"
    | "records"
    | "today"
    | "today/occurrences"
    | "today/records"
    | "today/checks",
  suffix = "",
): string {
  return `/locations/${locationId}/${resource}${suffix}`;
}
