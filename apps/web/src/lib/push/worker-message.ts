/** What the app and its service worker say to each other. public/sw.js can't import, so it repeats these. */
export const WORKER_MESSAGE = {
  OPEN: "open-notification",
  READY: "ready-for-notifications",
  RECEIVED: "notification-received",
} as const;

export type WorkerMessage =
  (typeof WORKER_MESSAGE)[keyof typeof WORKER_MESSAGE];
