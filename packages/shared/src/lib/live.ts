export const LIVE_EVENT = {
  NOTIFICATIONS: "notifications",
  NOTIFICATION_SETTINGS: "notification-settings",
  TODAY: "today",
} as const;

export type LiveEvent = (typeof LIVE_EVENT)[keyof typeof LIVE_EVENT];

/** The access rule in supabase/live-channel.sql compares against this exact name. */
export function liveTopic(clerkUserId: string): string {
  return `user:${clerkUserId}`;
}
