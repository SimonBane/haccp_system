"use client";

import { ORG_ROLE } from "@haccp/shared";
import { useAuth } from "@clerk/nextjs";
import { useMutationState } from "@tanstack/react-query";
import { useRecordsGrid } from "@/features/records/hooks/use-records-grid";
import { useRecordsList } from "@/features/records/hooks/use-records-list";
import { shownRange } from "@/features/records/lib/shown-range";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useOrgToday } from "@/features/tenant/use-org-today";
import { useIsMobile } from "@/hooks/use-mobile";
import { queryKeys } from "@/lib/api/query-keys";

/** On Today: once a check is saved, gets Records ready with it. Staff have no Records screen. */
export function RecordsAhead({ readAt }: { readAt: string }) {
  const { orgRole } = useAuth();
  const { locationId } = useLocation();
  const { today } = useOrgToday(readAt);
  const isMobile = useIsMobile();
  const saves = useMutationState({
    filters: { mutationKey: queryKeys.todaySaves(locationId) },
    select: (save) => save.state.status,
  });

  const enabled =
    orgRole === ORG_ROLE.ADMIN &&
    saves.length > 0 &&
    !saves.includes("pending");
  const range = shownRange(null, today);
  useRecordsGrid({ seed: null, range, enabled: enabled && !isMobile });
  useRecordsList({ seed: null, range, enabled: enabled && isMobile });

  return null;
}
