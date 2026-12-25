import type { NotificationKind } from "@haccp/shared";

export type PushDecision =
  | { when: "now" }
  | { when: "later"; at: Date }
  | { when: "never"; reason: "no access" | "already read" };

export type PushContext = {
  membershipId: string;
  kind: NotificationKind;
  hasAccess: boolean;
  isRead: boolean;
};

/** Asked right before each push. Settings and quiet hours belong here and nowhere else. */
export function decidePush({ hasAccess, isRead }: PushContext): PushDecision {
  if (!hasAccess) return { when: "never", reason: "no access" };
  if (isRead) return { when: "never", reason: "already read" };
  return { when: "now" };
}
