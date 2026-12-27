import { describe, expect, it, vi } from "vitest";
import { getLiveToken, type GetToken } from "@/lib/live/live-token";

const NOW = 1_800_000_000_000;
const now = () => NOW;

function tokenExpiringIn(seconds: number): string {
  const claims = JSON.stringify({ sub: "user_1", exp: NOW / 1000 + seconds });
  return `header.${Buffer.from(claims).toString("base64url")}.signature`;
}

describe("getLiveToken", () => {
  it("keeps a cached token with at least 40 seconds left", async () => {
    const cached = tokenExpiringIn(40);
    const getToken = vi.fn<GetToken>().mockResolvedValue(cached);

    await expect(getLiveToken(getToken, now)).resolves.toBe(cached);

    expect(getToken.mock.calls).toEqual([[]]);
  });

  it("asks for a new token when the cached one has less", async () => {
    const fresh = tokenExpiringIn(60);
    const getToken = vi
      .fn<GetToken>()
      .mockResolvedValueOnce(tokenExpiringIn(39))
      .mockResolvedValueOnce(fresh);

    await expect(getLiveToken(getToken, now)).resolves.toBe(fresh);

    expect(getToken.mock.calls).toEqual([[], [{ skipCache: true }]]);
  });

  it("reads claims whose encoding needs the URL-safe alphabet", async () => {
    const claims = JSON.stringify({ name: "???>>>~~~", exp: NOW / 1000 + 60 });
    const payload = Buffer.from(claims).toString("base64url");
    const cached = `header.${payload}.signature`;
    const getToken = vi.fn<GetToken>().mockResolvedValue(cached);

    expect(payload).toMatch(/[-_]/);
    await expect(getLiveToken(getToken, now)).resolves.toBe(cached);
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it("returns null when signed out", async () => {
    const getToken = vi.fn<GetToken>().mockResolvedValue(null);

    await expect(getLiveToken(getToken, now)).resolves.toBeNull();

    expect(getToken).toHaveBeenCalledTimes(1);
  });
});
