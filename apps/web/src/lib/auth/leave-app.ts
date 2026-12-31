import { getLocalizedPath } from "@haccp/shared";
import type { Locale } from "@/i18n/routing";

let leaving = false;
let openedApp = false;

/** Loads the page from scratch: screens that are kept hidden would hold what was typed. */
export function leaveApp(locale: Locale, path: string): void {
  leaving = true;
  window.location.replace(getLocalizedPath(locale, path));
}

export function isLeavingApp(): boolean {
  return leaving;
}

export function markAppOpened(): void {
  openedApp = true;
}

/** Whether somebody's screens were shown since this page was loaded. */
export function hasOpenedApp(): boolean {
  return openedApp;
}
