import type { NotificationKind } from "@haccp/shared";

export type PushDecision =
  { when: "now" } | { when: "later"; at: Date } | { when: "never" };

export type PushContext = {
  membershipId: string;
  kind: NotificationKind;
  hasAccess: boolean;
};

/** Asked right before each push. Settings and quiet hours belong here and nowhere else. */
export function decidePush({ hasAccess }: PushContext): PushDecision {
  return hasAccess ? { when: "now" } : { when: "never" };
}
