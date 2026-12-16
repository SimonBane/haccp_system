/** Checkbox lists: a plain click toggles one row; a shift-click sets every row from the anchor to it, like a desktop file list. */
export function toggleRowSelection(
  selected: ReadonlySet<string>,
  orderedIds: readonly string[],
  id: string,
  { anchor, extend }: { anchor: string | null; extend: boolean },
): Set<string> {
  const next = new Set(selected);
  const from = anchor ? orderedIds.indexOf(anchor) : -1;
  const to = orderedIds.indexOf(id);

  if (!extend || from === -1 || to === -1) {
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  }

  // The range follows the clicked row: it was off, so the range turns on, and the reverse.
  const select = !selected.has(id);
  for (const rowId of orderedIds.slice(
    Math.min(from, to),
    Math.max(from, to) + 1,
  )) {
    if (select) next.add(rowId);
    else next.delete(rowId);
  }
  return next;
}
