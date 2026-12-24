import { createECDH, randomBytes } from "node:crypto";
import https from "node:https";
import { connect, createServer, type AddressInfo, type Server } from "node:net";
import * as Sentry from "@sentry/hono/node";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { generateVAPIDKeys } from "web-push";

// The real SDK with our settings and the real web-push. Nothing leaves this computer.
const TRACE_ID = "0af7651916cd43dd8448eb211c80319c";
const DEVICE = "device-secret";
const TOKEN = "token-secret";

const received: string[] = [];
const envelopes: string[] = [];
const realAgent = https.globalAgent;
let server: Server;
let status = 201;
let sendPush: typeof import("./push-sender.js").sendPush;

beforeAll(async () => {
  // Not an http server, because Sentry would record what that receives.
  server = createServer((socket) => {
    let head = "";
    socket.on("data", (chunk) => {
      if (head.includes("\r\n\r\n")) return;
      head += chunk.toString("latin1");
      if (!head.includes("\r\n\r\n")) return;
      received.push(head.toLowerCase());
      socket.write(`HTTP/1.1 ${status} Any\r\nContent-Length: 0\r\n\r\n`);
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  // Every https call ends up at the server above, without TLS.
  const agent = new https.Agent();
  agent.createConnection = () => connect(port, "127.0.0.1");
  https.globalAgent = agent;

  const vapid = generateVAPIDKeys();
  vi.stubEnv("VAPID_PUBLIC_KEY", vapid.publicKey);
  vi.stubEnv("VAPID_PRIVATE_KEY", vapid.privateKey);
  vi.stubEnv("VAPID_SUBJECT", "mailto:team@example.com");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("SENTRY_DSN", "https://key@sentry.invalid/1");
  await import("../../instrument.js");
  const transport = Sentry.getClient()?.getTransport();
  if (!transport) throw new Error("Sentry did not start");
  transport.send = (envelope) => {
    envelopes.push(JSON.stringify(envelope));
    return Promise.resolve({});
  };

  ({ sendPush } = await import("./push-sender.js"));
});

afterAll(async () => {
  await Sentry.close();
  https.globalAgent.destroy();
  https.globalAgent = realAgent;
  server.close();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  received.length = 0;
  envelopes.length = 0;
});

let requests = 0;

/** A sampled request that calls out and then reports an error. */
async function inRequest(work: () => Promise<unknown>) {
  await Sentry.withIsolationScope(() =>
    Sentry.continueTrace(
      { sentryTrace: `${TRACE_ID}-b7ad6b7169203331-1`, baggage: undefined },
      () =>
        Sentry.startSpan({ name: "POST /records" }, async () => {
          await work();
          // Numbered, because Sentry drops an error it has just seen.
          Sentry.captureException(new Error(`later error ${++requests}`));
        }),
    ),
  );
  await Sentry.flush(2000);
  const error = envelopes.find((text) => text.includes("later error"));
  const trace = envelopes.find((text) => text.includes('"type":"span"'));
  if (!error || !trace) throw new Error("the error or the trace is missing");
  return { error, trace };
}

const push = () =>
  sendPush(
    {
      endpoint: `https://wns2-db5p.notify.windows.com/w/${DEVICE}?token=${TOKEN}`,
      p256dh: createECDH("prime256v1").generateKeys("base64url"),
      auth: randomBytes(16).toString("base64url"),
    },
    "{}",
    { notificationId: "0190f3a2-7b1c-7d4e-9a31-5c2f8e6b1a90", ttlSeconds: 60 },
  );

it("sees other outgoing calls, so the tests below prove something", async () => {
  const { error, trace } = await inRequest(
    () =>
      new Promise((resolve) =>
        https
          .get(`https://other.example/${DEVICE}`, (response) => {
            response.resume().on("end", resolve);
          })
          .end(),
      ),
  );

  expect(error).toContain(DEVICE);
  expect(trace).toContain(DEVICE);
  expect(received[0]).toContain("sentry-trace:");
});

it.each([
  [201, "sent"],
  [500, "failed"],
])(
  "tells Sentry nothing about the device when the answer is %i",
  async (code, result) => {
    status = code;

    const { error, trace } = await inRequest(async () => {
      expect(await push()).toMatchObject({ status: result });
    });

    for (const secret of [DEVICE, TOKEN]) {
      expect(error).not.toContain(secret);
      expect(trace).not.toContain(secret);
    }
  },
);

it("tells the push service nothing about our trace", async () => {
  await inRequest(push);

  expect(received).toHaveLength(1);
  expect(received[0]).toContain("topic:");
  expect(received[0]).not.toContain("sentry-trace:");
  expect(received[0]).not.toContain("baggage:");
});
