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
      locationName: null,
      locale: "bg",
      ...input,
    });
    return { json, push: JSON.parse(json) as Record<string, string> };
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("push payload", () => {
  it("carries just what our service worker shows, and nothing a browser acts on itself", async () => {
    const build = await loadBuild();

    expect(build().push).toEqual({
      title: "Title",
      body: "Body",
      url: `https://app.example.com/dashboard?notification=${ID}`,
      tag: ID,
      lang: "bg",
    });
  });

  it.each(["https://app.example.com", "https://app.example.com/"])(
    "links to the notification in the device's language from %s",
    async (webAppUrl) => {
      const build = await loadBuild(webAppUrl);

      expect(build({ locale: "bg" }).push.url).toBe(
        `https://app.example.com/dashboard?notification=${ID}`,
      );
      expect(build({ locale: "en" }).push).toMatchObject({
        url: `https://app.example.com/en/dashboard?notification=${ID}`,
        lang: "en",
      });
    },
  );

  it("shortens a very long text so the payload stays under 3000 bytes", async () => {
    const build = await loadBuild();
    const long = "я".repeat(5000);

    const { json, push } = build({ title: long, body: long });

    expect(Buffer.byteLength(json)).toBeLessThan(3000);
    expect(push.title).toBe(`${"я".repeat(119)}…`);
    expect(push.body).toBe(`${"я".repeat(499)}…`);
  });

  it("starts the text with the location, which survives shortening", async () => {
    const build = await loadBuild();

    expect(build({ locationName: "Annex" }).push.body).toBe("Annex · Body");

    const { json, push } = build({
      locationName: "Annex",
      body: "я".repeat(5000),
    });
    expect(push.body).toBe(`Annex · ${"я".repeat(491)}…`);
    expect(Buffer.byteLength(json)).toBeLessThan(3000);
  });

  it("leaves a text of exactly the limit alone", async () => {
    const build = await loadBuild();
    const title = "я".repeat(120);
    const body = "я".repeat(500);

    expect(build({ title, body }).push).toMatchObject({ title, body });
  });

  it("never cuts a character in half", async () => {
    const build = await loadBuild();
    const long = "😀".repeat(5000);

    const { json, push } = build({ title: long, body: long });

    expect(push.title).toBe(`${"😀".repeat(119)}…`);
    expect(push.body).toBe(`${"😀".repeat(499)}…`);
    expect(Buffer.byteLength(json)).toBeLessThan(3000);
  });
});
