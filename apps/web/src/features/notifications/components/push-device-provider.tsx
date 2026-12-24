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

function readRowState(permission: NotificationPermission | null): PushRowState {
  if (typeof window === "undefined") {
    return "hidden";
  }
  return pushRowState({
    configured: Boolean(VAPID_PUBLIC_KEY),
    supported: permission !== null,
    isIos: isIosDevice(navigator),
    isStandalone: window.matchMedia("(display-mode: standalone)").matches,
    permission,
  });
}

export function PushDeviceProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const locale = useLocale();
  const { fetchVoid } = useAuthenticatedFetch();
  const [permission, setPermission] = useState(readPermission);
  const [registeredFor, setRegisteredFor] = useState<string | null>(null);

  const register = useEffectEvent((input: PushSubscriptionInput) =>
    fetchVoid("/push-subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
  );

  useEffect(() => {
    if (!userId || !VAPID_PUBLIC_KEY || permission !== "granted") {
      return;
    }

    let isCurrent = true;
    void registerPushDevice({
      register: (input) => register(input),
      vapidPublicKey: VAPID_PUBLIC_KEY,
      locale,
    })
      .catch(() => false)
      .then((registered) => {
        if (isCurrent) {
          setRegisteredFor(registered ? userId : null);
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [userId, permission, locale]);

  useEffect(() => {
    // Allowed or blocked in the settings, the person comes back to the same page.
    const refresh = () => setPermission(readPermission());
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);

  const turnOn = useCallback(async () => {
    await Notification.requestPermission();
    setPermission(readPermission());
  }, []);

  const rowState = readRowState(permission);
  const pushOn =
    permission === "granted" &&
    registeredFor !== null &&
    registeredFor === userId;
  const value = useMemo(
    () => ({ rowState, pushOn, turnOn }),
    [rowState, pushOn, turnOn],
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
