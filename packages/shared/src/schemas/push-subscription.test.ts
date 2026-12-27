import { describe, expect, it } from "vitest";
import {
  pushSubscriptionInputSchema,
  pushSubscriptionRemoveSchema,
} from "./push-subscription.js";

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/x";
const keys = { p256dh: "BNc-ab_123", auth: "tBHI-tr_90" };

const parses = (input: Record<string, unknown>) =>
  pushSubscriptionInputSchema.safeParse({
    endpoint: ENDPOINT,
    keys,
    locale: "bg",
    ...input,
  }).success;

/** A path that makes the whole address this many characters long. */
const endpointOfLength = (length: number) =>
  "https://fcm.googleapis.com/".padEnd(length, "a");

describe("push subscription", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/x",
    "https://jmt17.google.com/fcm/send/x",
    "https://web.push.apple.com/x",
    "https://db5p.notify.windows.com/w/?token=x",
    "https://updates.push.services.mozilla.com/wpush/v2/x",
  ])("accepts %s", (endpoint) => {
    expect(parses({ endpoint })).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/x",
    "https://evilpush.apple.com.example.com/x",
    "https://evil-push.apple.com/x",
    "https://evil.fcm.googleapis.com/x",
    "https://push.apple.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://fcm.googleapis.com:443/x",
    "https://user@fcm.googleapis.com/x",
    "https://:secret@fcm.googleapis.com/x",
    "https://user:@fcm.googleapis.com/x",
    "https://:@fcm.googleapis.com/x",
    "https://FCM.googleapis.com/x",
    "https://fcm.googleapis.com./x",
    "https://web.push.apple.com./x",
    " https://fcm.googleapis.com/x",
    "https://fcm.googleapis.com/x\n",
    "https://fcm.googleapis.com/a b",
    "https:\\\\fcm.googleapis.com\\x",
    "https://localhost/x",
    "https://169.254.169.254/x",
    "https://169.254.169.254'.push.apple.com/x",
    "https://.push.apple.com/x",
    "fcm.googleapis.com/x",
    "",
  ])("refuses %j", (endpoint) => {
    expect(parses({ endpoint })).toBe(false);
  });

  it("accepts an address of at most 2048 characters", () => {
    expect(parses({ endpoint: endpointOfLength(2048) })).toBe(true);
    expect(parses({ endpoint: endpointOfLength(2049) })).toBe(false);
  });

  it.each(["p256dh", "auth"])(
    "wants %s in base64url of at most 100 characters",
    (name) => {
      const withKey = (value: string) =>
        parses({ keys: { ...keys, [name]: value } });

      expect(withKey("a".repeat(100))).toBe(true);
      expect(withKey("a".repeat(101))).toBe(false);
      expect(withKey("")).toBe(false);
      expect(withKey("ab+/")).toBe(false);
      expect(withKey("abc=")).toBe(false);
    },
  );

  it("wants a language the app has", () => {
    expect(parses({ locale: "en" })).toBe(true);
    expect(parses({ locale: "de" })).toBe(false);
  });

  it("removes by the same kind of address", () => {
    const removes = (endpoint: string) =>
      pushSubscriptionRemoveSchema.safeParse({ endpoint }).success;

    expect(removes(ENDPOINT)).toBe(true);
    expect(removes("https://localhost/x")).toBe(false);
  });
});
