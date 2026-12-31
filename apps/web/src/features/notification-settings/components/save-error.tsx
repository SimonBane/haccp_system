"use client";

import { useAuth } from "@clerk/nextjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useState, type RefObject } from "react";
import { SaveError } from "@/components/save-error";
import { queryKeys } from "@/lib/api/query-keys";
import {
  claimFailure,
  failureFor,
  failureQueryOptions,
  type KeptFailure,
} from "../lib/save-failure";

/** A failure whose control had gone, told by the first popup to open after it. */
export function MissedSaveError({
  popup,
  className,
}: {
  /** An element of the popup this is in. */
  popup: RefObject<Element | null>;
  className?: string;
}) {
  const t = useTranslations("NotificationMenu");
  const { userId } = useAuth();
  const queryClient = useQueryClient();
  const [viewer] = useState(() => Symbol());
  const { data } = useQuery<KeptFailure | null>(
    failureQueryOptions(queryKeys.notificationSettings(userId ?? "")),
  );

  // On every render: a popup reopened before it was gone keeps this mounted.
  useEffect(() => {
    const queryKey = queryKeys.notificationSettings(userId ?? "");
    claimFailure(queryClient, queryKey, viewer, popup.current);
  });

  const error = failureFor(data, viewer);

  return error ? (
    <div className={className}>
      <SaveError error={error} title={t("notSaved")} />
    </div>
  ) : null;
}
