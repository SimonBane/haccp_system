"use client";

import { useAuth } from "@clerk/nextjs";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { usePersonalPopup } from "@/hooks/use-personal-popup";
import { SettingsDialog } from "./components/settings-dialog";

type SettingsContextValue = { openSettings: () => void };

const SettingsContext = createContext<SettingsContextValue | null>(null);

/** Holds the popup, so it outlives the menu or drawer that opened it. */
export function SettingsProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const { open, show, close } = usePersonalPopup();
  const value = useMemo(() => ({ openSettings: show }), [show]);

  return (
    <SettingsContext.Provider value={value}>
      {children}
      {/* A key on the provider would remount the whole dashboard, so only the popup starts over. */}
      <SettingsDialog
        key={userId}
        open={open}
        onOpenChange={(next) => (next ? show() : close())}
      />
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const context = useContext(SettingsContext);

  if (!context) {
    throw new Error("useSettings must be used within a SettingsProvider");
  }

  return context;
}
