import * as Sentry from "@sentry/hono/node";
import { sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";

// The real SDK, wired as in production; only the last step, sending, is replaced.
vi.hoisted(() => {
  process.env.SENTRY_DSN = "https://public@sentry.invalid/1";
});
vi.mock("../../src/lib/sentry.js", () => ({ isSentryEnabled: () => true }));

await import("../../src/instrument.js");
const { db } = await import("../../src/core/db/client.js");
const transport = Sentry.getClient()?.getTransport();
if (!transport) throw new Error("Sentry has no transport");
const send = vi.spyOn(transport, "send").mockResolvedValue({});

it("keeps a failed query's values out of the traces", async () => {
  const value = "ivan@example.com";
  // The last digit marks the trace as sampled, which the sampler inherits.
  const sentryTrace = `${"a".repeat(32)}-${"b".repeat(16)}-1`;

  await Sentry.continueTrace({ sentryTrace, baggage: undefined }, () =>
    Sentry.startSpan({ name: "GET /test" }, () =>
      expect(db.execute(sql`select ${value}::uuid`)).rejects.toThrow(),
    ),
  );
  await Sentry.flush();

  const sent = JSON.stringify(send.mock.calls);
  expect(sent).toContain("22P02");
  expect(sent).not.toContain(value);
});
