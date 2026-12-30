"use client";

import {
  checkResponseSchema,
  type CheckResponse,
  type TargetResponse,
} from "@haccp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  checkApiPath,
  type CheckCard,
  type CheckTab,
} from "@/features/checks/lib/paths";
import { sameCheck } from "@/features/checks/lib/same-check";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import { CheckBuilder } from "./check-builder";

type CheckEditViewProps = {
  initialCheck: CheckResponse;
  initialView: CheckTab;
  initialCard: CheckCard | null;
  initialTargets: TargetResponse[];
  initialTargetsReadAt: string;
  initialLocationId: string;
};

/** The editor of a saved check. Every showing asks for the check again: someone else may have saved it. */
export function CheckEditView({
  initialCheck,
  initialLocationId,
  ...builderProps
}: CheckEditViewProps) {
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();
  const checkId = initialCheck.check.id;
  const queryKey = queryKeys.check(initialLocationId, checkId);

  const [shown, setShown] = useState(initialCheck);
  // A new one starts the builder over from the check that is shown.
  const [revision, setRevision] = useState(0);
  const [dirty, setDirty] = useState(false);

  const { data: latest } = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      fetchJson(checkApiPath(initialLocationId, checkId), checkResponseSchema, {
        signal,
      }),
    initialData: shown,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    meta: { quietRefetch: true },
  });

  const show = (next: CheckResponse) => {
    setShown(next);
    setRevision((current) => current + 1);
    setDirty(false);
  };

  const [seen, setSeen] = useState(latest);
  if (latest !== seen) {
    setSeen(latest);
    // Unsaved edits stay; saving them says that someone else changed the check.
    if (!dirty && !sameCheck(latest, shown)) show(latest);
  }

  return (
    <CheckBuilder
      {...builderProps}
      key={revision}
      mode={{ kind: "edit", check: shown.check }}
      initialSchedules={shown.schedules}
      initialReminders={shown.reminders}
      initialLocationId={initialLocationId}
      onDirtyChange={setDirty}
      onSaved={(saved) => {
        setShown(saved);
        queryClient.setQueryData(queryKey, saved);
      }}
      onDone={() => show(latest)}
    />
  );
}
