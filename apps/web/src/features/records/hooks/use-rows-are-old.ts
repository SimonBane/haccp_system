"use client";

import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useState } from "react";
import { useLocation } from "@/features/tenant/tenant-provider";
import { isSavingToday } from "@/features/today/lib/today-saves";
import { useOnReturn } from "@/hooks/use-screen-visits";

/**
 * Whether the rows were known to be old when the screen opened, until they have reloaded.
 * A change that arrives while the screen is open never hides them.
 */
export function useRowsAreOld(
  queryKey: QueryKey,
  /** `updatedAt` is when the rows were loaded; a reload that failed leaves the old ones to read. */
  { updatedAt, hasFailed }: { updatedAt: number; hasFailed: boolean },
): boolean {
  const queryClient = useQueryClient();
  const { locationId } = useLocation();

  const areOld = () =>
    updatedAt === 0 ||
    isSavingToday(queryClient, locationId) ||
    Boolean(queryClient.getQueryState(queryKey)?.isInvalidated);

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
