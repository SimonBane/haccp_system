import { describe, expect, it } from "vitest";
import { isIosDevice, pushRowState } from "@/lib/push/push-row-state";

const COMPUTER = {
  configured: true,
  supported: true,
  isIos: false,
  isStandalone: false,
  permission: "default",
  registrationFailed: false,
} as const;

const IPHONE_IN_SAFARI = {
  ...COMPUTER,
  supported: false,
  isIos: true,
  permission: null,
} as const;

describe("pushRowState", () => {
  it.each([
    ["without a key", { ...COMPUTER, configured: false }, "hidden"],
    [
      "on an iPhone without a key",
      { ...IPHONE_IN_SAFARI, configured: false },
      "hidden",
    ],
    ["on an iPhone in Safari", IPHONE_IN_SAFARI, "install_first"],
    [
      "in the installed iPhone app",
      { ...COMPUTER, isIos: true, isStandalone: true },
      "turn_on",
    ],
    [
      "in the installed app on an iPhone too old for push",
      { ...IPHONE_IN_SAFARI, isStandalone: true },
      "hidden",
    ],
    [
      "in another browser without push",
      { ...COMPUTER, supported: false, permission: null },
      "hidden",
    ],
    ["before the browser was asked", COMPUTER, "turn_on"],
    [
      "when notifications are blocked",
      { ...COMPUTER, permission: "denied" },
      "blocked",
    ],
    [
      "when notifications are allowed",
      { ...COMPUTER, permission: "granted" },
      "hidden",
    ],
    [
      "when they are allowed but the device could not be registered",
      { ...COMPUTER, permission: "granted", registrationFailed: true },
      "turn_on",
    ],
    [
      "when they were blocked after a failed registration",
      { ...COMPUTER, permission: "denied", registrationFailed: true },
      "blocked",
    ],
  ] as const)("%s", (_case, input, expected) => {
    expect(pushRowState(input)).toBe(expected);
  });
});

describe("isIosDevice", () => {
  it.each([
    ["an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7)", 5, true],
    ["an iPad", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5, true],
    ["a Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0, false],
    ["an Android phone", "Mozilla/5.0 (Linux; Android 16; Pixel 9)", 5, false],
    ["a touch laptop", "Mozilla/5.0 (Windows NT 10.0; Win64)", 10, false],
  ])("%s", (_case, userAgent, maxTouchPoints, expected) => {
    expect(isIosDevice({ userAgent, maxTouchPoints })).toBe(expected);
  });
});
