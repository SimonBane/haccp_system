import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_KIND,
  type NotificationSettings,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { decidePush, type PushContext } from "./push-decision.js";

/** Thursday, 14:00 in Sofia. */
const NOW = Temporal.Instant.from("2026-12-24T12:00:00Z");

const context: PushContext = {
  membershipId: "membership",
  kind: NOTIFICATION_KIND.TEST,
  hasAccess: true,
  isRead: false,
  settings: DEFAULT_NOTIFICATION_SETTINGS,
  timeZone: "Europe/Sofia",
  now: NOW,
};

const TURNED_OFF: NotificationSettings = {
  ...DEFAULT_NOTIFICATION_SETTINGS,
  enabled: false,
};

describe("decidePush", () => {
  it("sends now with the default settings", () => {
    expect(decidePush(context)).toEqual({ when: "now" });
  });

  it.each<[string, Partial<NotificationSettings>]>([
    ["turned off", { enabled: false }],
    ["paused", { pausedUntil: "2026-12-24T13:00:00.000Z" }],
    [
      "outside working hours",
      {
        workingHours: {
          monday: { from: "08:00", to: "18:00" },
          tuesday: null,
          wednesday: null,
          thursday: null,
          friday: null,
          saturday: null,
          sunday: null,
        },
      },
    ],
  ])("never sends to someone %s", (reason, changes) => {
    const settings = { ...DEFAULT_NOTIFICATION_SETTINGS, ...changes };

    expect(decidePush({ ...context, settings })).toEqual({
      when: "never",
      reason,
    });
  });

  it.each([
    ["no access", { hasAccess: false, isRead: true }],
    ["already read", { isRead: true }],
  ])("gives %s as the reason before the settings", (reason, changes) => {
    expect(
      decidePush({ ...context, ...changes, settings: TURNED_OFF }),
    ).toEqual({ when: "never", reason });
  });
});
