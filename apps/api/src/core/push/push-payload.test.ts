import { afterEach, describe, expect, it, vi } from "vitest";

const ID = "0190f3a2-7b1c-7d4e-9a31-5c2f8e6b1a90";

async function loadBuild(webAppUrl = "https://app.example.com") {
  vi.resetModules();
  vi.stubEnv("WEB_APP_URL", webAppUrl);
  const { buildPushPayload } = await import("./push-payload.js");

  return (input: Partial<Parameters<typeof buildPushPayload>[0]> = {}) => {
    const json = buildPushPayload({
      notificationId: ID,
      title: "Title",
      body: "Body",
      locale: "bg",
      ...input,
    });
    return {
      json,
      ...(JSON.parse(json) as {
        web_push: number;
        notification: Record<string, string>;
      }),
    };
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("push payload", () => {
  it("is a declarative web push that our service worker gets to handle", async () => {
    const build = await loadBuild();

    expect(JSON.parse(build().json)).toEqual({
      web_push: 8030,
      mutable: true,
      notification: {
        title: "Title",
        body: "Body",
        navigate: `https://app.example.com/dashboard?notification=${ID}`,
        tag: ID,
        lang: "bg",
      },
    });
  });

  it.each(["https://app.example.com", "https://app.example.com/"])(
    "links to the notification in the device's language from %s",
    async (webAppUrl) => {
      const build = await loadBuild(webAppUrl);

      expect(build({ locale: "bg" }).notification.navigate).toBe(
        `https://app.example.com/dashboard?notification=${ID}`,
      );
      expect(build({ locale: "en" }).notification).toMatchObject({
        navigate: `https://app.example.com/en/dashboard?notification=${ID}`,
        lang: "en",
      });
    },
  );

  it("shortens a very long text so the payload stays under 3000 bytes", async () => {
    const build = await loadBuild();
    const long = "я".repeat(5000);

    const { json, notification } = build({ title: long, body: long });

    expect(Buffer.byteLength(json)).toBeLessThan(3000);
    expect(notification.title).toBe(`${"я".repeat(119)}…`);
    expect(notification.body).toBe(`${"я".repeat(499)}…`);
  });

  it("leaves a text of exactly the limit alone", async () => {
    const build = await loadBuild();
    const title = "я".repeat(120);
    const body = "я".repeat(500);

    expect(build({ title, body }).notification).toMatchObject({ title, body });
  });

  it("never cuts a character in half", async () => {
    const build = await loadBuild();
    const long = "😀".repeat(5000);

    const { json, notification } = build({ title: long, body: long });

    expect(notification.title).toBe(`${"😀".repeat(119)}…`);
    expect(notification.body).toBe(`${"😀".repeat(499)}…`);
    expect(Buffer.byteLength(json)).toBeLessThan(3000);
  });
});
