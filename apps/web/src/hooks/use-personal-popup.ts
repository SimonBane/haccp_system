import { useAuth } from "@clerk/nextjs";
import { useCallback, useState } from "react";
import {
  createAnswerGuard,
  isStrayClose,
} from "@/features/notification-settings/lib/first-open";

const DOUBLE_CLICK_MS = 500;

/** Open means open for whoever opened it, so it closes when someone else signs in. */
export function usePersonalPopup() {
  const { userId } = useAuth();
  const [popup, setPopup] = useState(() => ({
    owner: null as string | null | undefined,
    openedAt: new Date(),
  }));

  const [guard] = useState(() => createAnswerGuard(DOUBLE_CLICK_MS));

  const show = useCallback(() => {
    guard.arrived();
    setPopup({ owner: userId, openedAt: new Date() });
  }, [guard, userId]);
  const close = useCallback(
    () => setPopup((current) => ({ ...current, owner: null })),
    [],
  );

  /** A close the person asks for: Base UI says how, a plain button doesn't. */
  const dismiss = useCallback(
    (_open?: boolean, details?: { reason: string }) => {
      if (!isStrayClose(details?.reason, guard)) close();
    },
    [guard, close],
  );

  return {
    open: Boolean(userId) && popup.owner === userId,
    openedAt: popup.openedAt,
    show,
    close,
    dismiss,
  };
}
