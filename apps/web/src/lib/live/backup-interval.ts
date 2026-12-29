import type { LiveStatus } from "@/lib/live/live-connection";

export function backupInterval(status: LiveStatus): number {
  // While connected too: a ping is sent once, and can get lost.
  return status === "disconnected" ? 30_000 : 5 * 60_000;
}
