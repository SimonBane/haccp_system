"use client";

import { useAuth } from "@clerk/nextjs";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { SettingsDialog } from "./components/settings-dialog";

type SettingsContextValue = { openSettings: () => void };

const SettingsContext = createContext<SettingsContextValue | null>(null);

/** Holds the popup, so it outlives the menu or drawer that opened it. */
export function SettingsProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const [open, setOpen] = useState(false);
  const [owner, setOwner] = useState(userId);
  const value = useMemo(() => ({ openSettings: () => setOpen(true) }), []);

  // A key on the provider would remount the whole dashboard, so only the popup starts over.
  if (owner !== userId) {
    setOwner(userId);
    setOpen(false);
  }

  return (
    <SettingsContext.Provider value={value}>
      {children}
      <SettingsDialog key={userId} open={open} onOpenChange={setOpen} />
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
