"use client";

import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useState } from "react";
import { useOnReturn } from "@/hooks/use-screen-visits";
import { areRowsKnownOld } from "./last-change";

/**
 * Whether the rows were known to be old when the screen opened, until they have reloaded.
 * A change that arrives while the screen is open never hides them.
 */
export function useRowsAreOld(
  queryKey: QueryKey,
  /** `updatedAt` is when the rows were loaded; a reload that failed leaves the old ones to read. */
  { updatedAt, hasFailed }: { updatedAt: number; hasFailed: boolean },
  /** A save under way is about to change them. */
  isSaving?: () => boolean,
): boolean {
  const queryClient = useQueryClient();

  const areOld = () =>
    Boolean(isSaving?.()) || areRowsKnownOld(queryClient, queryKey, updatedAt);

  const [checked, setChecked] = useState(() => ({
    updatedAt,
    areOld: areOld(),
  }));
  useOnReturn(() => setChecked({ updatedAt, areOld: areOld() }));

  if (checked.areOld && checked.updatedAt !== updatedAt) {
    setChecked({ updatedAt, areOld: areOld() });
  }

  return checked.areOld && !hasFailed;
}
