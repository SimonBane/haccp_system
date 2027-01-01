"use client";

import { useState } from "react";
import { clashDisplay, type ClashDisplay } from "../lib/clash-display";
import type { SavedRecord } from "../lib/entry-draft";
import { omitKeys } from "../lib/omit-keys";

/** Where the choice about another record is shown, for each check of a form or list. */
export function useClashDisplay() {
  const [putAside, setPutAside] = useState<Record<string, string>>({});

  return {
    displayOf: (
      key: string,
      clash: SavedRecord | null,
      isBusy: boolean,
    ): ClashDisplay =>
      clashDisplay({
        recordedAt: clash?.recordedAt ?? null,
        putAside: putAside[key],
        isBusy,
      }),
    putAside: (key: string, clash: SavedRecord) =>
      setPutAside((current) => ({ ...current, [key]: clash.recordedAt })),
    /** Shows the popup again. */
    askAgain: (keys: readonly string[]) =>
      setPutAside((current) => omitKeys(current, keys)),
  };
}
