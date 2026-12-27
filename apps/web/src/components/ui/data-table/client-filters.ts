import type { ColumnFiltersState } from "@tanstack/react-table";

/** An undefined or empty value removes the column's filter. */
export function withColumnFilter(
  filters: ColumnFiltersState,
  columnId: string,
  value: string | string[] | undefined,
): ColumnFiltersState {
  const others = filters.filter((filter) => filter.id !== columnId);
  return value === undefined || value.length === 0
    ? others
    : [...others, { id: columnId, value }];
}
