export function gridPageCount(total: number, pageSize: number): number {
  if (pageSize <= 0) {
    return 1;
  }

  return Math.max(1, Math.ceil(total / pageSize));
}

export function lastPageIndex(total: number, pageSize: number): number {
  return gridPageCount(total, pageSize) - 1;
}

export function clampPageIndex(
  pageIndex: number,
  total: number,
  pageSize: number,
): number {
  return Math.min(Math.max(0, pageIndex), lastPageIndex(total, pageSize));
}

/** A row nested under another is shown but never paged, so it stays out of the page's count. */
export function countPagedRows<TRow>(
  rows: readonly TRow[],
  isNested?: (row: TRow) => boolean,
): number {
  return isNested ? rows.filter((row) => !isNested(row)).length : rows.length;
}
