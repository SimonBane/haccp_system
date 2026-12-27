import { createMiddleware } from "hono/factory";
import { timingSafeEqual } from "node:crypto";
import { env } from "../../env.js";
import type { AppEnv } from "../../types.js";
import { UnauthorizedError } from "../errors/app-errors.js";

function isCronSecret(candidate: string): boolean {
  const expected = Buffer.from(env.CRON_SECRET);
  const actual = Buffer.from(candidate);

  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export const requireCronSecret = createMiddleware<AppEnv>(async (c, next) => {
  const token = c.req.header("Authorization")?.replace(/^Bearer /, "");

  if (!token || !isCronSecret(token)) {
    throw new UnauthorizedError();
  }

  await next();
});
