import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { API_ERROR_CODE, apiErrorSchema } from "@haccp/shared";
import { DrizzleQueryError } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ConflictError,
  InternalError,
  ServiceUnavailableError,
  ValidationError,
} from "../errors/app-errors.js";
import { logger } from "../../lib/logger.js";
import type { AppEnv } from "../../types.js";
import {
  errorHandler,
  notFoundHandler,
  validationHook,
} from "./error-handler.js";
import { requestIdMiddleware } from "./request-id.js";

const sentry = vi.hoisted(() => ({
  enabled: false,
  captureException: vi.fn(),
}));

vi.mock("../../lib/sentry.js", () => ({
  isSentryEnabled: () => sentry.enabled,
}));
vi.mock("@sentry/hono/node", () => ({
  captureException: sentry.captureException,
  getIsolationScope: () => ({ setAttribute: vi.fn() }),
}));

const logError = vi.spyOn(logger, "error").mockImplementation(() => {});

beforeEach(() => {
  sentry.enabled = false;
  sentry.captureException.mockClear();
  logError.mockClear();
});

function testApp() {
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });
  app.use("*", requestIdMiddleware);
  app.onError(errorHandler);
  app.notFound(notFoundHandler);
  return app;
}

async function errorBody(response: Response) {
  const body = apiErrorSchema.parse(await response.json());
  expect(body.requestId).toBe(response.headers.get("X-Request-Id"));
  return body;
}

describe("errorHandler", () => {
  it("returns safe 4xx messages and stable actionable codes", async () => {
    const app = testApp();
    app.get("/conflict", () => {
      throw new ConflictError("A location with this name already exists", {
        code: API_ERROR_CODE.LOCATION_NAME_EXISTS,
      });
    });

    const response = await app.request("/conflict");
    const body = await errorBody(response);

    expect(response.status).toBe(409);
    expect(body).toMatchObject({
      error: API_ERROR_CODE.LOCATION_NAME_EXISTS,
      message: "A location with this name already exists",
    });
  });

  it("sanitizes explicit internal errors", async () => {
    const app = testApp();
    app.get("/internal", () => {
      throw new InternalError("Failed to create temperature detail");
    });

    const response = await app.request("/internal");
    const body = await errorBody(response);

    expect(response.status).toBe(500);
    expect(body).toMatchObject({
      error: API_ERROR_CODE.INTERNAL,
      message: "An unexpected error occurred",
    });
    expect(JSON.stringify(body)).not.toContain("temperature detail");
  });

  it("logs and reports an internal error", async () => {
    sentry.enabled = true;
    const failure = new InternalError("Failed to create temperature detail");
    const app = testApp();
    app.get("/internal", () => {
      throw failure;
    });

    const { requestId } = await errorBody(await app.request("/internal"));

    expect(logError).toHaveBeenCalledExactlyOnceWith(
      { err: failure, requestId },
      "Failed to create temperature detail",
    );
    expect(sentry.captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: {
        request_id: requestId,
        api_error_code: API_ERROR_CODE.INTERNAL,
        http_status: "500",
      },
    });
  });

  it.each([
    ["malformed JSON", 400, { "Content-Type": "application/json" }, "{"],
    ["an empty JSON body", 400, { "Content-Type": "application/json" }, ""],
    ["another content type", 415, { "Content-Type": "text/plain" }, "name"],
  ])(
    "answers %s with %i, not as our failure",
    async (_, status, headers, body) => {
      sentry.enabled = true;
      const app = testApp();
      const route = createRoute({
        method: "post",
        path: "/body",
        request: {
          body: {
            content: {
              "application/json": { schema: z.object({ name: z.string() }) },
            },
          },
        },
        responses: { 204: { description: "Saved" } },
      });
      app.openapi(route, (c) => c.body(null, 204));

      const response = await app.request("/body", {
        method: "POST",
        headers,
        body,
      });

      expect(response.status).toBe(status);
      expect((await errorBody(response)).error).toBe(API_ERROR_CODE.VALIDATION);
      expect(logError).not.toHaveBeenCalled();
      expect(sentry.captureException).not.toHaveBeenCalled();
    },
  );

  it("still treats a 5xx from the framework as our failure", async () => {
    sentry.enabled = true;
    const app = testApp();
    app.get("/broken", () => {
      throw new HTTPException(502, { message: "upstream secret" });
    });

    const response = await app.request("/broken");

    expect(response.status).toBe(500);
    expect((await errorBody(response)).message).not.toContain("secret");
    expect(sentry.captureException).toHaveBeenCalledOnce();
  });

  it("sanitizes unknown exceptions", async () => {
    const app = testApp();
    app.get("/unknown", () => {
      throw new Error("database connection secret");
    });

    const response = await app.request("/unknown");
    const body = await errorBody(response);

    expect(response.status).toBe(500);
    expect(body.message).toBe("An unexpected error occurred");
    expect(JSON.stringify(body)).not.toContain("database connection secret");
  });

  it("answers 503 for a database query timeout and still reports it", async () => {
    sentry.enabled = true;
    const timeout = Object.assign(new Error("The query did not finish"), {
      code: "QUERY_TIMEOUT",
    });
    const app = testApp();
    app.get("/timeout", () => {
      throw new DrizzleQueryError("select secret", [], timeout);
    });

    const response = await app.request("/timeout");
    const body = await errorBody(response);

    expect(response.status).toBe(503);
    expect(body).toMatchObject({
      error: API_ERROR_CODE.SERVICE_UNAVAILABLE,
      message: "Service temporarily unavailable",
    });
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(sentry.captureException).toHaveBeenCalledOnce();
  });

  it("does not report other unavailable services", async () => {
    sentry.enabled = true;
    const app = testApp();
    app.get("/unavailable", () => {
      throw new ServiceUnavailableError("Identity provider timed out");
    });

    const response = await app.request("/unavailable");

    expect(response.status).toBe(503);
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("formats thrown Zod errors", async () => {
    const app = testApp();
    app.get("/zod", () => {
      z.object({ name: z.string() }).parse({});
      return new Response(null, { status: 204 });
    });

    const response = await app.request("/zod");
    const body = await errorBody(response);

    expect(response.status).toBe(400);
    expect(body.error).toBe(API_ERROR_CODE.VALIDATION);
    expect(body.details).toBeDefined();
  });

  it("formats OpenAPI request validation failures", async () => {
    const app = testApp();
    const route = createRoute({
      method: "post",
      path: "/validated",
      request: {
        body: {
          required: true,
          content: {
            "application/json": {
              schema: z.object({ name: z.string().min(1) }),
            },
          },
        },
      },
      responses: {
        200: {
          description: "OK",
          content: {
            "application/json": { schema: z.object({ ok: z.boolean() }) },
          },
        },
        400: {
          description: "Validation error",
          content: { "application/json": { schema: apiErrorSchema } },
        },
      },
    });
    app.openapi(route, (c) => c.json({ ok: true }, 200));

    const response = await app.request("/validated", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "" }),
    });
    const body = await errorBody(response);

    expect(response.status).toBe(400);
    expect(body.error).toBe(API_ERROR_CODE.VALIDATION);
    expect(body.details).toBeDefined();
    expect(body).not.toHaveProperty("success");
  });

  it("formats route misses", async () => {
    const response = await testApp().request("/missing");
    const body = await errorBody(response);

    expect(response.status).toBe(404);
    expect(body.error).toBe(API_ERROR_CODE.NOT_FOUND);
  });

  it("does not serialize arbitrary details on business errors unless supplied", async () => {
    const app = testApp();
    app.get("/validation", () => {
      throw new ValidationError("Invalid business state");
    });

    const body = await errorBody(await app.request("/validation"));
    expect(body).not.toHaveProperty("details");
  });

  it("serializes details a conflict supplies, for the client to act on", async () => {
    const app = testApp();
    app.get("/conflict", () => {
      throw new ConflictError("A measurement keeps what it measures", {
        code: API_ERROR_CODE.FORM_FIELD_PARAMETER_CHANGED,
        details: { fieldIds: [] },
      });
    });

    const body = await errorBody(await app.request("/conflict"));
    expect(body.error).toBe(API_ERROR_CODE.FORM_FIELD_PARAMETER_CHANGED);
    expect(body.details).toEqual({ fieldIds: [] });
  });
});
