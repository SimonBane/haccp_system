import type { UserSummary } from "@haccp/shared";

export function actorName(user: UserSummary | null): string | null {
  if (!user) return null;
  const name = `${user.firstName} ${user.lastName}`.trim();
  return name === "" ? null : name;
}

/** Always rendered as `DD.MM.YYYY`, independent of locale, per product decision. */
export function formatOccurrenceDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}.${month}.${year}`;
}

/**
 * `recordedAt`/`createdAt`/`voidedAt` are instants — render them in the site's zone.
 * The date is always `DD.MM.YYYY`, independent of locale, per product decision.
 */
export function formatRecordInstant(
  timestamp: string,
  locale: string,
  timeZone: string,
): string {
  const at = Temporal.Instant.from(timestamp).epochMilliseconds;

  const parts = new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone,
  }).formatToParts(at);
  const part = (type: "day" | "month" | "year") =>
    parts.find((p) => p.type === type)?.value ?? "";
  const datePart = `${part("day")}.${part("month")}.${part("year")}`;

  const timePart = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(at);

  return `${datePart}, ${timePart}`;
}

export function formatRecordTimeOfDay(
  timestamp: string,
  locale: string,
  timeZone: string,
): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(Temporal.Instant.from(timestamp).epochMilliseconds);
}
