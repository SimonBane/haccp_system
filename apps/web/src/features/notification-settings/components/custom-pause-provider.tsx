"use client";

import { useAuth } from "@clerk/nextjs";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { CustomPauseDialog } from "./custom-pause-dialog";

type CustomPauseContextValue = { openCustomPause: () => void };

const CustomPauseContext = createContext<CustomPauseContextValue | null>(null);

/** Holds the popup, so it outlives the menu or drawer that opened it. */
export function CustomPauseProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const [popup, setPopup] = useState(() => ({
    open: false,
    openedAt: new Date(),
  }));
  const [owner, setOwner] = useState(userId);
  const value = useMemo(
    () => ({
      openCustomPause: () => setPopup({ open: true, openedAt: new Date() }),
    }),
    [],
  );

  // A key on the provider would remount the whole dashboard, so only the popup starts over.
  if (owner !== userId) {
    setOwner(userId);
    setPopup((current) => ({ ...current, open: false }));
  }

  return (
    <CustomPauseContext.Provider value={value}>
      {children}
      <CustomPauseDialog
        key={userId}
        open={popup.open}
        openedAt={popup.openedAt}
        onOpenChange={(open) => setPopup((current) => ({ ...current, open }))}
      />
    </CustomPauseContext.Provider>
  );
}

export function useCustomPause(): CustomPauseContextValue {
  const context = useContext(CustomPauseContext);

  if (!context) {
    throw new Error("useCustomPause must be used within a CustomPauseProvider");
  }

  return context;
}
