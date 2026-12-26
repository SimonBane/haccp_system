"use client";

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
  const [open, setOpen] = useState(false);
  const value = useMemo(() => ({ openSettings: () => setOpen(true) }), []);

  return (
    <SettingsContext.Provider value={value}>
      {children}
      <SettingsDialog open={open} onOpenChange={setOpen} />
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
