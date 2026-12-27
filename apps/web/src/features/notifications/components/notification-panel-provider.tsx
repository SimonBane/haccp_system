"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

type NotificationPanelContextValue = {
  open: boolean;
  setOpen: (open: boolean) => void;
};

const NotificationPanelContext =
  createContext<NotificationPanelContextValue | null>(null);

/** Whether the list is open, in the popover or in the sheet: only one of them exists at a time. */
export function NotificationPanelProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const value = useMemo(() => ({ open, setOpen }), [open]);

  return (
    <NotificationPanelContext.Provider value={value}>
      {children}
    </NotificationPanelContext.Provider>
  );
}

export function useNotificationPanel(): NotificationPanelContextValue {
  const context = useContext(NotificationPanelContext);

  if (!context) {
    throw new Error(
      "useNotificationPanel must be used within a NotificationPanelProvider",
    );
  }

  return context;
}
