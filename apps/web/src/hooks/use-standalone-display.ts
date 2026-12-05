import * as React from "react";

const STANDALONE_QUERY = "(display-mode: standalone)";

function subscribe(onStoreChange: () => void) {
  const mql = window.matchMedia(STANDALONE_QUERY);
  mql.addEventListener("change", onStoreChange);
  return () => mql.removeEventListener("change", onStoreChange);
}

function getSnapshot() {
  // iOS before 16.4 only exposes the home-screen launch through `navigator.standalone`.
  return (
    window.matchMedia(STANDALONE_QUERY).matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

function getServerSnapshot() {
  return false;
}

/** True when launched from the home screen: no browser bar, so no back button or tabs. */
export function useStandaloneDisplay() {
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
