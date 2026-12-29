"use client";

import { useEffect, useRef, type RefObject } from "react";

/** For code that runs after a save: whether there is still something on screen to tell. */
export function useMountedRef(): RefObject<boolean> {
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  return mountedRef;
}
