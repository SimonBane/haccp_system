import { verifyToken } from "@clerk/backend";
import { ORG_ROLE } from "@haccp/shared";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { env } from "../../env.js";
import {
  isClerkMisconfiguration,
  isInvalidTokenError,
  withClerkTimeout,
} from "../auth/clerk-errors.js";
import {
  extractOrgIdFromPayload,
  extractOrgRoleFromPayload,
} from "../auth/clerk-token.js";
import {
  ForbiddenError,
  ServiceUnavailableError,
  UnauthorizedError,
} from "../errors/app-errors.js";
import { logger } from "../../lib/logger.js";
import type { AppEnv } from "../../types.js";

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const token = c.req.header("Authorization")?.replace(/^Bearer /, "");

  if (!token) {
    throw new UnauthorizedError();
  }

  let payload;
  try {
    // JWKS fetch has no timeout in @clerk/backend; without this a hung connection hangs the request.
    payload = await withClerkTimeout(
      verifyToken(token, { secretKey: env.CLERK_SECRET_KEY }),
    );
  } catch (error) {
    // 401 only for a bad token — the web app treats 401 as signed out, so a JWKS blip must not mass-sign-out tablets.
    if (isInvalidTokenError(error)) {
      throw new UnauthorizedError("Invalid or expired token");
    }

    if (isClerkMisconfiguration(error)) {
      logger.error(
        { err: error },
        "Clerk secret key rejected during verification",
      );
      throw new ServiceUnavailableError(
        "Could not verify your session. Please try again.",
      );
    }

    if (error instanceof ServiceUnavailableError) {
      throw error;
    }

    logger.error({ err: error }, "Token verification failed upstream");
    throw new ServiceUnavailableError(
      "Could not verify your session. Please try again.",
    );
  }

  const claims = payload as Record<string, unknown>;

  c.set("userId", payload.sub);
  c.set("orgId", extractOrgIdFromPayload(claims));
  c.set("orgRole", extractOrgRoleFromPayload(claims));

  await next();
});

function assertOrgAdmin(c: Context<AppEnv>): void {
  if (c.get("orgRole") !== ORG_ROLE.ADMIN) {
    throw new ForbiddenError("Admin access required");
  }
}

export const requireOrgAdmin = createMiddleware<AppEnv>(async (c, next) => {
  assertOrgAdmin(c);
  await next();
});
