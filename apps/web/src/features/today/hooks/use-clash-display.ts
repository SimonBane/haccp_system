"use client";

import { useState } from "react";
import type { SavedRecord } from "../lib/entry-draft";
import { clashDisplay, type ClashDisplay } from "../lib/clash-display";
import { useSideBySide } from "./use-side-by-side";

/** Where the choice about another record is shown, for each check of a form or list. */
export function useClashDisplay() {
  const isWide = useSideBySide();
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
        isWide,
        isBusy,
      }),
    putAside: (key: string, clash: SavedRecord) =>
      setPutAside((current) => ({ ...current, [key]: clash.recordedAt })),
  };
}
