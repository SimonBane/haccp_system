"use client";

import { backupInterval } from "@/lib/live/backup-interval";
import { useLiveStatus } from "@/lib/live/live-provider";

/** Saves reload the rows through Today's live messages; these catch up on the ones that got lost. */
export function useRecordsReloads() {
  const status = useLiveStatus();

  return {
    meta: { quietRefetch: true },
    refetchInterval: backupInterval(status),
    refetchOnWindowFocus: true,
  };
}
