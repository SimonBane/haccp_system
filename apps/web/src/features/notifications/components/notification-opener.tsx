"use client";

import {
  notificationResponseSchema,
  type NotificationResponse,
} from "@haccp/shared";
import { useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useState } from "react";
import { z } from "zod";
import { usePathname, useRouter } from "@/i18n/navigation";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { useOpenNotification } from "../hooks/use-open-notification";

const openMessageSchema = z.object({
  type: z.literal("open-notification"),
  id: z.string(),
});

async function tellServiceWorker(message: { type: string; id?: string }) {
  const { active } = await navigator.serviceWorker.ready;
  active?.postMessage(message);
}

/** Opens a tapped push: its id comes from the service worker, or in the address of a new window. */
export function NotificationOpener() {
  const router = useRouter();
  const pathname = usePathname();
  const addressId = useSearchParams().get("notification");
  const [messageId, setMessageId] = useState<string | null>(null);
  const { fetchJson } = useAuthenticatedFetch();
  const openNotification = useOpenNotification();
  const id = messageId ?? addressId;

  const load = useEffectEvent((signal: AbortSignal) =>
    fetchJson(
      `/notifications/${encodeURIComponent(id ?? "")}`,
      notificationResponseSchema,
      { signal },
    ),
  );

  const finish = useEffectEvent((notification: NotificationResponse | null) => {
    setMessageId(null);
    // Replaced, or going back to the address would open it again.
    const replace = addressId !== null;
    if (notification) {
      openNotification(notification, { replace });
    } else if (replace) {
      router.replace(pathname);
    }
  });

  useEffect(() => {
    if (!id) {
      return;
    }
    const controller = new AbortController();
    void load(controller.signal)
      // Gone, not theirs or offline: the app is open, and the bell has what is left.
      .catch(() => null)
      .then((notification) => {
        if (!controller.signal.aborted) {
          finish(notification);
        }
      });
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      return;
    }
    const onMessage = (event: MessageEvent) => {
      const message = openMessageSchema.safeParse(event.data);
      if (message.success) {
        void tellServiceWorker({
          type: "notification-received",
          id: message.data.id,
        });
        setMessageId(message.data.id);
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    // Asks for a tap made while this page was loading.
    void tellServiceWorker({ type: "ready-for-notifications" });
    return () =>
      navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  return null;
}
