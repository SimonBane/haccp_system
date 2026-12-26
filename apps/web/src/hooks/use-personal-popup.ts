import { useAuth } from "@clerk/nextjs";
import { useCallback, useState } from "react";

/** Open means open for whoever opened it, so it closes when someone else signs in. */
export function usePersonalPopup() {
  const { userId } = useAuth();
  const [popup, setPopup] = useState(() => ({
    owner: null as string | null | undefined,
    openedAt: new Date(),
  }));

  const show = useCallback(
    () => setPopup({ owner: userId, openedAt: new Date() }),
    [userId],
  );
  const close = useCallback(
    () => setPopup((current) => ({ ...current, owner: null })),
    [],
  );

  return {
    open: Boolean(userId) && popup.owner === userId,
    openedAt: popup.openedAt,
    show,
    close,
  };
}
