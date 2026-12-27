import { useAuth } from "@clerk/nextjs";
import { useState } from "react";
import { createAnswerGuard, isStrayClose } from "@/lib/popup-guard";
import { currentInstant } from "@haccp/shared";

const DOUBLE_CLICK_MS = 500;

/** Open means open for whoever opened it, so it closes when someone else signs in. */
export function usePersonalPopup() {
  const { userId } = useAuth();
  const [popup, setPopup] = useState(() => ({
    owner: null as string | null | undefined,
    openedAt: currentInstant(),
  }));

  const [guard] = useState(() => createAnswerGuard(DOUBLE_CLICK_MS));

  const show = () => {
    guard.arrived();
    setPopup({ owner: userId, openedAt: currentInstant() });
  };
  const close = () => setPopup((current) => ({ ...current, owner: null }));

  /** A close the person asks for: Base UI says how, a plain button doesn't. */
  const dismiss = (_open?: boolean, details?: { reason: string }) => {
    if (!isStrayClose(details?.reason, guard)) close();
  };

  return {
    open: Boolean(userId) && popup.owner === userId,
    openedAt: popup.openedAt,
    show,
    close,
    dismiss,
  };
}
