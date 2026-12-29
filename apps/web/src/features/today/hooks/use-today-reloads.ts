"use client";

import { LIVE_EVENT } from "@haccp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useLiveEvent } from "@/lib/live/live-provider";
import { onTodayMessage } from "../lib/today-reloads";

/** Reloads Today when somebody at the location saves. */
export function useTodayReloads(): void {
  const { locationId } = useLocation();
  const queryClient = useQueryClient();

  useLiveEvent(LIVE_EVENT.TODAY, (message) => {
    void onTodayMessage(queryClient, locationId, message);
  });
}
