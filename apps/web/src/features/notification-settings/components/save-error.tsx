"use client";

import { useAuth } from "@clerk/nextjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { getApiErrorPresentation } from "@/lib/api/error-presentation";
import { queryKeys } from "@/lib/api/query-keys";
import {
  claimFailure,
  failureFor,
  failureQueryOptions,
  type KeptFailure,
} from "../lib/save-failure";

/** Shown by the control whose change failed: phones have no toasts. */
export function SaveError({ error }: { error: Error | null }) {
  const t = useTranslations("ApiErrors");

  if (!error) {
    return null;
  }

  const { message, description } = getApiErrorPresentation(error, t);

  return (
    <p role="alert" className="pt-2 text-destructive">
      {message}
      {description ? ` ${description}` : null}
    </p>
  );
}

/** A failure whose control had gone, told by the first popup to open after it. */
export function MissedSaveError({ className }: { className?: string }) {
  const { userId } = useAuth();
  const queryClient = useQueryClient();
  const [viewer] = useState(() => Symbol());
  const { data } = useQuery<KeptFailure | null>(
    failureQueryOptions(queryKeys.notificationSettings(userId ?? "")),
  );

  useEffect(() => {
    if (data) {
      const queryKey = queryKeys.notificationSettings(userId ?? "");
      claimFailure(queryClient, queryKey, viewer);
    }
  }, [data, queryClient, userId, viewer]);

  const error = failureFor(data, viewer);

  return error ? (
    <div className={className}>
      <SaveError error={error} />
    </div>
  ) : null;
}
