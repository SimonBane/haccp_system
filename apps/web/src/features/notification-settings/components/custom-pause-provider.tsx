"use client";

import { useAuth } from "@clerk/nextjs";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePersonalPopup } from "@/hooks/use-personal-popup";
import { createAnswerGuard } from "../lib/first-open";
import { CustomPauseDialog } from "./custom-pause-dialog";

/** The second click of a double click lands on the new popup's backdrop. */
const DOUBLE_CLICK_MS = 500;

type CustomPauseContextValue = { openCustomPause: () => void };

const CustomPauseContext = createContext<CustomPauseContextValue | null>(null);

/** Holds the popup, so it outlives the menu or drawer that opened it. */
export function CustomPauseProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const { open, openedAt, show, close } = usePersonalPopup();
  const [guard] = useState(() => createAnswerGuard(DOUBLE_CLICK_MS));
  const value = useMemo(
    () => ({
      openCustomPause: () => {
        guard.arrived();
        show();
      },
    }),
    [guard, show],
  );

  return (
    <CustomPauseContext.Provider value={value}>
      {children}
      {/* A key on the provider would remount the whole dashboard, so only the popup starts over. */}
      <CustomPauseDialog
        key={userId}
        open={open}
        openedAt={openedAt}
        onDismiss={() => {
          if (guard.accepts()) close();
        }}
        onSaved={close}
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
