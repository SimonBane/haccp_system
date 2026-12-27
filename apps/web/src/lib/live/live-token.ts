import { currentInstant } from "@haccp/shared";

// The next heartbeat is 25 seconds away, and the server closes the channel when its token expires.
const MIN_TIME_LEFT_MS = 40_000;

export type GetToken = (options?: {
  skipCache?: boolean;
}) => Promise<string | null>;

function expiresAt(token: string): number {
  const payload = token.split(".")[1] ?? "";
  const claims = JSON.parse(
    atob(payload.replaceAll("-", "+").replaceAll("_", "/")),
  ) as { exp: number };
  return claims.exp * 1000;
}

export async function getLiveToken(
  getToken: GetToken,
  now: () => number = () => currentInstant().epochMilliseconds,
): Promise<string | null> {
  const token = await getToken();
  if (!token || expiresAt(token) - now() >= MIN_TIME_LEFT_MS) {
    return token;
  }
  return getToken({ skipCache: true });
}
