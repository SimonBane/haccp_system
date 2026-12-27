const isoDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isCalendarDate(date: string): boolean {
  return isoDatePattern.test(date);
}

/** False for a day that doesn't exist, and for a half-typed year such as 0026. */
export function isRealCalendarDate(date: string): boolean {
  return (
    isCalendarDate(date) &&
    date >= "0100" &&
    calendarDay(date).toString() === date
  );
}

function assertCalendarDate(date: string): void {
  if (!isoDatePattern.test(date)) {
    throw new Error(`Invalid calendar date: ${date}`);
  }
}

function calendarParts(date: string): {
  year: number;
  month: number;
  day: number;
} {
  const match = isoDatePattern.exec(date);
  if (!match) {
    throw new Error(`Invalid calendar date: ${date}`);
  }

  const [, year, month, day] = match;
  return { year: Number(year), month: Number(month), day: Number(day) };
}

/** Rolls a day that doesn't exist forward (30 February is 2 March), where `PlainDate.from` would throw. */
export function calendarDay(date: string): Temporal.PlainDate {
  const { year, month, day } = calendarParts(date);
  return new Temporal.PlainDate(year, 1, 1)
    .add({ months: month - 1 })
    .add({ days: day - 1 });
}

export function addCalendarDays(date: string, days: number): string {
  return calendarDay(date).add({ days }).toString();
}

export function calendarDateRange(
  startDate: string,
  numberOfDays: number,
): string[] {
  return Array.from({ length: numberOfDays }, (_, index) =>
    addCalendarDays(startDate, index),
  );
}

/** ISO calendar dates are lexicographically ordered, so string compare is the calendar compare. */
export function compareCalendarDates(a: string, b: string): number {
  assertCalendarDate(a);
  assertCalendarDate(b);
  return a < b ? -1 : a > b ? 1 : 0;
}

export function startOfCalendarMonth(date: string): string {
  return calendarDay(date).with({ day: 1 }).toString();
}

export function endOfCalendarMonth(date: string): string {
  const day = calendarDay(date);
  return day.with({ day: day.daysInMonth }).toString();
}

/** Clamps to the last valid day, so 2026-03-31 minus one month is 2026-02-28. */
export function addCalendarMonths(date: string, months: number): string {
  return calendarDay(date).add({ months }).toString();
}
