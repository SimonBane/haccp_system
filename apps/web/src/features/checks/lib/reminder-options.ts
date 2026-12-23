/** Minutes from a check time, earliest first. */
export const REMINDER_OFFSETS = [-60, -30, -10, -5, 0, 5, 10, 30, 60] as const;

export type ReminderLabels = {
  duration: (minutes: number) => string;
  before: (duration: string) => string;
  after: (duration: string) => string;
  atTime: string;
};

export function unusedReminderOffsets(chosen: readonly number[]): number[] {
  return REMINDER_OFFSETS.filter((offset) => !chosen.includes(offset));
}

export function addReminder(
  chosen: readonly number[],
  offset: number,
): number[] {
  return [...new Set([...chosen, offset])].sort((a, b) => a - b);
}

export function formatReminderOffset(
  offset: number,
  labels: ReminderLabels,
): string {
  if (offset === 0) return labels.atTime;
  const duration = labels.duration(Math.abs(offset));
  return offset < 0 ? labels.before(duration) : labels.after(duration);
}
