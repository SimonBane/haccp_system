import type { Event, Log } from "@sentry/hono/node";
import * as Sentry from "@sentry/hono/node";
import { DrizzleQueryError } from "drizzle-orm";
import postgres from "postgres";
import { afterEach, describe, expect, it, vi } from "vitest";

// The real SDK, wired as in production; only the last step, sending, is replaced.
vi.hoisted(() => {
  process.env.SENTRY_DSN = "https://public@sentry.invalid/1";
});
vi.mock("./lib/sentry.js", () => ({ isSentryEnabled: () => true }));

const { app } = await import("./app.js");
const { NotFoundError } = await import("./core/errors/app-errors.js");

const transport = Sentry.getClient()?.getTransport();
if (!transport) throw new Error("Sentry has no transport");
vi.spyOn(transport, "send").mockResolvedValue({});

const events: Event[] = [];
const logs: Log[] = [];
Sentry.addEventProcessor((event) => {
  events.push(event);
  return event;
});
Sentry.getClient()?.on("beforeCaptureLog", (log) => logs.push(log));

// Joined, because Sentry attaches the source lines around each frame.
const SECRET = ["ivan", "example.com"].join("@");

app.get("/test/query", () => {
  const cause = Object.assign(
    new postgres.PostgresError(
      `invalid input syntax for type uuid: "${SECRET}"`,
    ),
    { code: "22P02", detail: `Failing row contains (${SECRET}).` },
  );
  throw new DrizzleQueryError("select 1 where id = $1", [SECRET], cause);
});
app.get("/test/missing", () => {
  throw new NotFoundError("Location not found");
});

describe("what production reports", () => {
  afterEach(() => {
    events.length = 0;
    logs.length = 0;
  });

  it("sends a failed query once, without its values", async () => {
    const response = await app.request("/test/query");
    await Sentry.flush();

    expect(response.status).toBe(500);
    expect(events).toHaveLength(1);
    expect(logs).toHaveLength(1);
    for (const sent of [JSON.stringify(events), JSON.stringify(logs)]) {
      expect(sent).toContain("select 1 where id = $1");
      expect(sent).toContain("22P02");
      expect(sent).not.toContain(SECRET);
    }
  });

  it("sends nothing for an answer the client caused", async () => {
    const response = await app.request("/test/missing");
    await Sentry.flush();

    expect(response.status).toBe(404);
    expect(events).toEqual([]);
    expect(logs).toEqual([]);
  });
});
