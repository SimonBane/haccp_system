"use client";

import { useAuth, useClerk } from "@clerk/nextjs";
import { useLocale } from "next-intl";
import { useEffect, useEffectEvent, useRef } from "react";
import { isLeavingApp, leaveApp, markAppOpened } from "@/lib/auth/leave-app";
import { sessionChange, type Identity } from "@/lib/auth/session-change";
import { getClerkLocalePath } from "@/lib/clerk-localization";

/** Starts the app over when somebody else, or nobody, is signed in: another tab can do that too. */
export function SessionWatcher() {
  const { isLoaded, userId, orgId } = useAuth();
  const { client } = useClerk();
  const locale = useLocale();
  const first = useRef<Identity | null>(null);

  useEffect(() => {
    if (!isLoaded) return;
    const now = { userId: userId ?? null, orgId: orgId ?? null };
    const change = first.current && sessionChange(first.current, now);
    if (change) {
      leaveApp(
        getClerkLocalePath(
          locale,
          change === "signed-out" ? "/sign-in" : "/dashboard",
        ),
      );
    } else if (now.userId !== null) {
      first.current = now;
      markAppOpened();
    }
  }, [isLoaded, userId, orgId, locale]);

  const onRestored = useEffectEvent(() => {
    if (isLeavingApp()) window.location.reload();
    // The browser froze this page, so it missed what happened meanwhile.
    else void client?.reload().catch(() => undefined);
  });
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) onRestored();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  return null;
}
