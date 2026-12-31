"use client";

import { LIVE_EVENT } from "@haccp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useLiveEvent } from "@/lib/live/live-provider";
import { onTodayMessage } from "../lib/today-reloads";

/** Mounted on every dashboard page, so Records hears of saves too, and a day loaded earlier does while Today is closed. */
export function TodayReloads() {
  const { locationId } = useLocation();
  const queryClient = useQueryClient();

  useLiveEvent(LIVE_EVENT.TODAY, (message) => {
    void onTodayMessage(queryClient, locationId, message);
  });

  return null;
}
