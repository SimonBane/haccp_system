/** `null` while the choice has to wait. */
export type ClashDisplay = "popup" | "card" | null;

export function clashDisplay({
  recordedAt,
  putAside,
  isWide,
  isBusy,
}: {
  /** When the other record was saved; null without one. */
  recordedAt: string | null;
  /** The other record whose popup was already closed. */
  putAside: string | undefined;
  isWide: boolean;
  /** Being typed in, or other rows are being saved. */
  isBusy: boolean;
}): ClashDisplay {
  if (recordedAt === null) return null;
  if (!isWide || putAside === recordedAt) return "card";
  // A popup would take the keys meant for the field.
  return isBusy ? null : "popup";
}
