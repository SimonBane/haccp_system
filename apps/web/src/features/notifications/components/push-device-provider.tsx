"use client";

import { useAuth } from "@clerk/nextjs";
import type { PushSubscriptionInput } from "@haccp/shared";
import { useLocale } from "next-intl";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { env } from "@/env";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { reportUnexpectedWebError } from "@/lib/api/error-reporting";
import { registerPushDevice } from "@/lib/push/push-device";
import {
  isIosDevice,
  pushRowState,
  type PushRowState,
} from "@/lib/push/push-row-state";

const VAPID_PUBLIC_KEY = env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

type PushDeviceContextValue = {
  rowState: PushRowState;
  /** The API knows this device, so the system shows what arrives. */
  pushOn: boolean;
  turnOn: () => Promise<void>;
  /** What decides whether the device can be asked for permission at all. */
  canAsk: { installed: boolean; permission: NotificationPermission | null };
};

const PushDeviceContext = createContext<PushDeviceContextValue | null>(null);

/** Null where there is no push, and on the server. */
function readPermission(): NotificationPermission | null {
  const supported =
    typeof window !== "undefined" &&
    "Notification" in window &&
    "PushManager" in window &&
    "serviceWorker" in navigator;

  return supported ? Notification.permission : null;
}

function isInstalled(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(display-mode: standalone)").matches
  );
}

function readRowState(
  permission: NotificationPermission | null,
  registrationFailed: boolean,
): PushRowState {
  if (typeof window === "undefined") {
    return "hidden";
  }
  return pushRowState({
    configured: Boolean(VAPID_PUBLIC_KEY),
    supported: permission !== null,
    isIos: isIosDevice(navigator),
    isStandalone: isInstalled(),
    permission,
    registrationFailed,
  });
}

export function PushDeviceProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const locale = useLocale();
  const { fetchVoid } = useAuthenticatedFetch();
  const [permission, setPermission] = useState(readPermission);
  const [lastAttempt, setLastAttempt] = useState<{
    userId: string;
    failed: boolean;
  } | null>(null);
  const [retries, setRetries] = useState(0);
  const attempt = lastAttempt?.userId === userId ? lastAttempt : null;
  const registrationFailed = attempt?.failed ?? false;

  const register = useEffectEvent((input: PushSubscriptionInput) =>
    fetchVoid("/push-subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
  );

  const report = useEffectEvent((error: unknown) => {
    // Once in a row, and never offline: every return to the page tries again.
    if (navigator.onLine && !registrationFailed) {
      reportUnexpectedWebError(error);
    }
  });

  const retry = useEffectEvent(() => {
    if (registrationFailed && document.visibilityState === "visible") {
      setRetries((count) => count + 1);
    }
  });

  useEffect(() => {
    if (!userId || !VAPID_PUBLIC_KEY || permission !== "granted") {
      return;
    }

    let isCurrent = true;
    void registerPushDevice({
      register: (input) => register(input),
      vapidPublicKey: VAPID_PUBLIC_KEY,
      locale,
    }).then(
      (registered) => {
        if (isCurrent) {
          setLastAttempt(registered ? { userId, failed: false } : null);
        }
      },
      (error: unknown) => {
        if (isCurrent) {
          report(error);
          setLastAttempt({ userId, failed: true });
        }
      },
    );

    return () => {
      isCurrent = false;
    };
  }, [userId, permission, locale, retries]);

  useEffect(() => {
    // Allowed or blocked in the settings, the person comes back to the same page.
    const refresh = () => {
      setPermission(readPermission());
      retry();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);

  const turnOn = useCallback(async () => {
    await Notification.requestPermission();
    setPermission(readPermission());
    if (registrationFailed) {
      setRetries((count) => count + 1);
    }
  }, [registrationFailed]);

  const rowState = readRowState(permission, registrationFailed);
  const pushOn = permission === "granted" && attempt?.failed === false;
  const installed = isInstalled();
  const askable = VAPID_PUBLIC_KEY ? permission : null;
  const value = useMemo(
    () => ({
      rowState,
      pushOn,
      turnOn,
      canAsk: { installed, permission: askable },
    }),
    [rowState, pushOn, turnOn, installed, askable],
  );

  return (
    <PushDeviceContext.Provider value={value}>
      {children}
    </PushDeviceContext.Provider>
  );
}

export function usePushDevice(): PushDeviceContextValue {
  const context = useContext(PushDeviceContext);

  if (!context) {
    throw new Error("usePushDevice must be used within a PushDeviceProvider");
  }

  return context;
}
