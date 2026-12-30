let leaving = false;

/** Loads the page from scratch: screens that are kept hidden would hold what was typed. */
export function leaveApp(path: string): void {
  leaving = true;
  window.location.replace(path);
}

export function isLeavingApp(): boolean {
  return leaving;
}
