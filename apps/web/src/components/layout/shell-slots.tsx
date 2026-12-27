"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

type SlotName = "lead" | "title" | "center" | "actions";

type SlotTargets = Partial<Record<SlotName, HTMLElement | null>>;

type ShellSlotContextValue = {
  targets: SlotTargets;
  setTarget: (name: SlotName, node: HTMLElement | null) => void;
};

const ShellSlotContext = createContext<ShellSlotContextValue | null>(null);

export function ShellSlotProvider({ children }: { children: ReactNode }) {
  const [targets, setTargets] = useState<SlotTargets>({});

  const setTarget = (name: SlotName, node: HTMLElement | null) => {
    setTargets((previous) =>
      previous[name] === node ? previous : { ...previous, [name]: node },
    );
  };

  const value = { targets, setTarget };

  return (
    <ShellSlotContext.Provider value={value}>
      {children}
    </ShellSlotContext.Provider>
  );
}

export function useShellSlotRef(name: SlotName) {
  const context = useContext(ShellSlotContext);
  const setTarget = context?.setTarget;

  // Kept: React detaches and attaches again when a ref function changes.
  return useCallback(
    (node: HTMLElement | null) => {
      setTarget?.(name, node);
    },
    [name, setTarget],
  );
}

function ShellSlot({
  name,
  children,
}: {
  name: SlotName;
  children: ReactNode;
}) {
  const context = useContext(ShellSlotContext);
  const target = context?.targets[name] ?? null;

  return target ? createPortal(children, target) : null;
}

/** Sits left of the title and, unlike it, never clips what it holds. */
export function MobileHeaderLead({ children }: { children: ReactNode }) {
  return <ShellSlot name="lead">{children}</ShellSlot>;
}

export function MobileHeaderTitle({ children }: { children: ReactNode }) {
  return <ShellSlot name="title">{children}</ShellSlot>;
}

export function MobileHeaderActions({ children }: { children: ReactNode }) {
  return <ShellSlot name="actions">{children}</ShellSlot>;
}
