"use client";

import { useEffect, useMemo } from "react";
import { createSearchCommitter, GRID_SEARCH_DEBOUNCE_MS } from "./grid-search";

export function useSearchCommitter(
  onCommit: (value: string) => void,
  delayMs: number = GRID_SEARCH_DEBOUNCE_MS,
): (value: string) => void {
  // Kept: a new committer would drop the search still waiting to be sent.
  const committer = useMemo(
    () => createSearchCommitter({ onCommit, delayMs }),
    [onCommit, delayMs],
  );

  // A screen left mid-search is kept, so its list must match the text on return.
  useEffect(() => committer.flush, [committer]);

  return committer.push;
}
