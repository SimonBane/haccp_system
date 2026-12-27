/** Undoes `calendarDateToLocalDate`: date pickers work in local midnights. */
/* oxlint-disable eslint-js/no-restricted-syntax -- the picker's own zone is the right one here */
export function localTodayDateFromDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
/* oxlint-enable eslint-js/no-restricted-syntax */

/** A "YYYY-MM-DD" calendar date as local midnight, for date pickers; dates stay strings elsewhere. */
export function calendarDateToLocalDate(date: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

/** "19.11.2026", the same in every locale. */
export function formatNumericDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}.${month}.${year}`;
}
