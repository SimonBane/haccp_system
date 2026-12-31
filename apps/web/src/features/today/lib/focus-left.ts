import type { FocusEvent } from "react";

/** For `onBlur` on a form or a row, which also hears the focus move between its own fields. */
export function focusLeft(event: FocusEvent): boolean {
  return !event.currentTarget.contains(event.relatedTarget);
}
