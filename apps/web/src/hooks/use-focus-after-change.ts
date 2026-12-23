"use client";

import { useEffect, useRef } from "react";

type FindElement = () => HTMLElement | null | undefined;

/** Moves focus once `value` has changed on screen, for controls that disappear when used. */
export function useFocusAfterChange(value: unknown) {
  const pending = useRef<FindElement | null>(null);

  useEffect(() => {
    pending.current?.()?.focus();
    pending.current = null;
  }, [value]);

  return (find: FindElement) => {
    pending.current = find;
  };
}
