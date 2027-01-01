"use client";

import { useAuth, useClerk } from "@clerk/nextjs";
import {
  notificationSettingsResponseSchema,
  type PauseNotifications,
  type UpdateNotificationSettings,
} from "@haccp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { RefObject } from "react";
import { useOrgTimeZone } from "@/features/tenant/use-org-timezone";
import { isMobileViewport } from "@/hooks/use-mobile";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import { shownBeside, tellElsewhere } from "../lib/save-failure";
import {
  applyPause,
  applyResume,
  applyUpdate,
  settingsMutationOptions,
} from "../lib/settings-cache";
import { useNotSavedToast } from "./use-not-saved-toast";

const beside = <T extends { error: Error | null }>(mutation: T): T => ({
  ...mutation,
  error: shownBeside(mutation.error),
});

/** Takes the element beside which the control's latest error is read; without it, failures are told elsewhere. */
export function useNotificationSettingsMutations(
  control?: RefObject<Element | null>,
) {
  const { userId } = useAuth();
  const clerk = useClerk();
  const { fetchJson } = useAuthenticatedFetch();
  const queryClient = useQueryClient();
  const toast = useNotSavedToast();
  const timeZone = useOrgTimeZone();
  const queryKey = queryKeys.notificationSettings(userId ?? "");

  const request = (path: string, method: string, body?: object) =>
    fetchJson(
      `/notification-settings${path}`,
      notificationSettingsResponseSchema,
      {
        method,
        ...(body && {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      },
    );

  // Asked of Clerk when sending: the component may be gone by then, its userId stale.
  const isCurrent = () => clerk.user?.id === userId;
  const asker = {
    isCurrent,
    control: () => control?.current ?? null,
    whenGone: (error: Error) =>
      tellElsewhere(queryClient, queryKey, error, {
        isPhone: isMobileViewport(),
        toast,
      }),
  };

  const update = useMutation(
    settingsMutationOptions<UpdateNotificationSettings>(queryClient, queryKey, {
      send: (change) => request("", "PATCH", change),
      preview: applyUpdate,
      ...asker,
    }),
  );

  const pause = useMutation(
    settingsMutationOptions<PauseNotifications>(queryClient, queryKey, {
      send: (choice) => request("/pause", "POST", choice),
      preview: applyPause(timeZone),
      ...asker,
    }),
  );

  const resume = useMutation(
    settingsMutationOptions<void>(queryClient, queryKey, {
      send: () => request("/pause", "DELETE"),
      preview: applyResume,
      ...asker,
    }),
  );

  return {
    update: beside(update),
    pause: beside(pause),
    resume: beside(resume),
  };
}
