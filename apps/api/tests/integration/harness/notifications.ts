import { NOTIFICATION_KIND } from "@haccp/shared";

/** For tests about notifications in general, whatever they say. */
export const REMINDER = {
  kind: NOTIFICATION_KIND.CHECK_REMINDER,
  data: { scheduledTime: "09:00", checkNames: ["Cleaning"] },
};
