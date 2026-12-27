import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** False on the server and until React listens on the page. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
