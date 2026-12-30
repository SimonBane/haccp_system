"use client";

import { useClerk } from "@clerk/nextjs";
import { useLocale } from "next-intl";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { leaveApp } from "@/lib/auth/leave-app";
import { getClerkLocalePath } from "@/lib/clerk-localization";
import { removePushDevice } from "@/lib/push/push-device";

// Shared by all buttons: a menu closed and opened again mounts a new one.
let signingOut: Promise<void> | null = null;

function signOutOnce(run: () => Promise<void>): Promise<void> {
  signingOut ??= run().finally(() => {
    signingOut = null;
  });
  return signingOut;
}

/** Also stops this device's pushes, which would otherwise go on for the person who left. */
export function useSignOut(): () => Promise<void> {
  const { signOut } = useClerk();
  const { fetchVoid } = useAuthenticatedFetch();
  const locale = useLocale();

  return () => {
    const run = async () => {
      await removePushDevice({
        remove: (endpoint) =>
          fetchVoid("/push-subscriptions", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint }),
          }),
      });
      await signOut(() => leaveApp(getClerkLocalePath(locale, "/sign-in")));
    };

    return signOutOnce(run);
  };
}
