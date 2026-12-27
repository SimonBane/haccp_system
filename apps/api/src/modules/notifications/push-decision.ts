import {
  quietReason,
  type NotificationKind,
  type NotificationSettings,
  type QuietReason,
} from "@haccp/shared";

export type PushDecision =
  | { when: "now" }
  | { when: "later"; at: Temporal.Instant }
  | { when: "never"; reason: "no access" | "already read" | QuietReason };

export type PushContext = {
  membershipId: string;
  kind: NotificationKind;
  hasAccess: boolean;
  isRead: boolean;
  settings: NotificationSettings;
  /** Of the notification's organization. */
  timeZone: string;
  now: Temporal.Instant;
};

/** Asked right before each push. A quiet one is dropped, not postponed: the bell still has it. */
export function decidePush({
  hasAccess,
  isRead,
  settings,
  timeZone,
  now,
}: PushContext): PushDecision {
  if (!hasAccess) return { when: "never", reason: "no access" };
  if (isRead) return { when: "never", reason: "already read" };
  const quiet = quietReason(settings, { now, timeZone });
  if (quiet) return { when: "never", reason: quiet };
  return { when: "now" };
}
