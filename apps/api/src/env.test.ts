import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateVAPIDKeys } from "web-push";

const vapid = generateVAPIDKeys();

const BASE_ENV = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://user:pass@db.example.com:6543/haccp",
  REDIS_URL: "rediss://user:pass@redis.example.com:6379",
  CLERK_SECRET_KEY: "sk_live_realvalue",
  CLERK_PUBLISHABLE_KEY: "pk_live_realvalue",
  CLERK_WEBHOOK_SIGNING_SECRET: "whsec_realvalue",
  CRON_SECRET: "a_real_cron_secret_value",
  WEB_APP_URL: "https://app.example.com",
  CORS_ORIGIN: "https://app.example.com",
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  VAPID_SUBJECT: "mailto:team@example.com",
  SUPABASE_URL: "https://project.supabase.invalid",
  SUPABASE_SECRET_KEY: "sb_secret_realvalue",
} as const;

const ENV_KEYS = [
  "NODE_ENV",
  "DATABASE_URL",
  "DIRECT_DATABASE_URL",
  "REDIS_URL",
  "CLERK_SECRET_KEY",
  "CLERK_PUBLISHABLE_KEY",
  "CLERK_WEBHOOK_SIGNING_SECRET",
  "CRON_SECRET",
  "WEB_APP_URL",
  "CORS_ORIGIN",
  "API_PORT",
  "VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT",
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
] as const;

function applyEnv(overrides: Record<string, string | undefined>): void {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }

  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) {
      process.env[key] = value;
    }
  }
}

async function loadEnv() {
  vi.resetModules();
  return import("./env.js");
}

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("env in production", () => {
  it("accepts a fully valid production configuration", async () => {
    applyEnv(BASE_ENV);

    await expect(loadEnv()).resolves.toBeDefined();
  });

  it("rejects a localhost WEB_APP_URL", async () => {
    applyEnv({ ...BASE_ENV, WEB_APP_URL: "http://localhost:3000" });

    await expect(loadEnv()).rejects.toThrow(/WEB_APP_URL/);
  });

  it("rejects a missing CORS_ORIGIN falling back to the localhost default", async () => {
    applyEnv({ ...BASE_ENV, CORS_ORIGIN: undefined });

    await expect(loadEnv()).rejects.toThrow(/CORS_ORIGIN/);
  });

  it("rejects an insecure (http) public CORS origin", async () => {
    applyEnv({ ...BASE_ENV, CORS_ORIGIN: "http://app.example.com" });

    await expect(loadEnv()).rejects.toThrow(/CORS_ORIGIN/);
  });

  it("rejects a malformed CORS origin", async () => {
    applyEnv({ ...BASE_ENV, CORS_ORIGIN: "not-a-url" });

    await expect(loadEnv()).rejects.toThrow(/CORS_ORIGIN/);
  });

  it("rejects a placeholder DATABASE_URL", async () => {
    applyEnv({
      ...BASE_ENV,
      DATABASE_URL:
        "postgresql://postgres:[YOUR-PASSWORD]@db.example.com:6543/haccp",
    });

    await expect(loadEnv()).rejects.toThrow(/DATABASE_URL/);
  });

  it("rejects a localhost REDIS_URL", async () => {
    applyEnv({ ...BASE_ENV, REDIS_URL: "redis://localhost:6379" });

    await expect(loadEnv()).rejects.toThrow(/REDIS_URL/);
  });

  it("rejects startup when the Clerk webhook signing secret is missing", async () => {
    applyEnv({ ...BASE_ENV, CLERK_WEBHOOK_SIGNING_SECRET: undefined });

    await expect(loadEnv()).rejects.toThrow(/CLERK_WEBHOOK_SIGNING_SECRET/);
  });

  it("rejects a placeholder Clerk secret key", async () => {
    applyEnv({ ...BASE_ENV, CLERK_SECRET_KEY: "changeme" });

    await expect(loadEnv()).rejects.toThrow(/CLERK_SECRET_KEY/);
  });

  it("rejects a missing CRON_SECRET", async () => {
    applyEnv({ ...BASE_ENV, CRON_SECRET: undefined });

    await expect(loadEnv()).rejects.toThrow(/CRON_SECRET/);
  });

  it("rejects a placeholder CRON_SECRET", async () => {
    applyEnv({ ...BASE_ENV, CRON_SECRET: "changeme" });

    await expect(loadEnv()).rejects.toThrow(/CRON_SECRET/);
  });

  it.each([
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "VAPID_SUBJECT",
    "SUPABASE_URL",
    "SUPABASE_SECRET_KEY",
  ])("rejects a missing %s", async (name) => {
    applyEnv({ ...BASE_ENV, [name]: undefined });

    await expect(loadEnv()).rejects.toThrow(`${name}: ${name} is required`);
  });

  it.each(["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "SUPABASE_SECRET_KEY"])(
    "rejects a placeholder %s without repeating it",
    async (name) => {
      applyEnv({ ...BASE_ENV, [name]: "secret-changeme" });

      await expect(loadEnv()).rejects.toSatisfy((error: Error) => {
        return (
          error.message.includes(name) && !error.message.includes("secret-")
        );
      });
    },
  );

  it.each([
    ["VAPID_PUBLIC_KEY", vapid.publicKey],
    ["VAPID_PRIVATE_KEY", vapid.privateKey],
  ])("rejects a cut-off %s without repeating it", async (name, key) => {
    const cutOff = key.slice(0, -1);
    applyEnv({ ...BASE_ENV, [name]: cutOff });

    await expect(loadEnv()).rejects.toSatisfy(
      ({ message }: Error) =>
        message.includes(`${name}: ${name} must be`) &&
        !message.includes(cutOff),
    );
  });

  it.each([
    ["VAPID_PUBLIC_KEY", `${vapid.publicKey}=`],
    ["VAPID_PUBLIC_KEY", `${vapid.publicKey.slice(0, -1)}+`],
    ["VAPID_PRIVATE_KEY", `${vapid.privateKey}=`],
    ["VAPID_PRIVATE_KEY", `"${vapid.privateKey.slice(0, -2)}"`],
  ])(
    "rejects a %s that isn't base64url of the right length",
    async (name, key) => {
      applyEnv({ ...BASE_ENV, [name]: key });

      await expect(loadEnv()).rejects.toThrow(`${name}: ${name} must be`);
    },
  );

  it.each(["mailto:team@example.com", "https://app.example.com"])(
    "accepts %s as VAPID_SUBJECT",
    async (subject) => {
      applyEnv({ ...BASE_ENV, VAPID_SUBJECT: subject });

      await expect(loadEnv()).resolves.toBeDefined();
    },
  );

  it.each([
    "team@example.com",
    "mailto:",
    "mailto:team",
    "mailto: team@example.com",
    "mailto:[owner]@example.com",
    "http://app.example.com",
    "https://localhost:3000",
  ])("rejects %j as VAPID_SUBJECT", async (subject) => {
    applyEnv({ ...BASE_ENV, VAPID_SUBJECT: subject });

    await expect(loadEnv()).rejects.toThrow("VAPID_SUBJECT must be");
  });

  it("never repeats a rejected VAPID_SUBJECT", async () => {
    applyEnv({ ...BASE_ENV, VAPID_SUBJECT: "owner-address" });

    await expect(loadEnv()).rejects.toSatisfy(
      (error: Error) => !error.message.includes("owner-address"),
    );
  });

  it.each([
    "http://project.supabase.co",
    "https://localhost:54321",
    "https://placeholder.supabase.co",
  ])("rejects %s as SUPABASE_URL without repeating it", async (url) => {
    applyEnv({ ...BASE_ENV, SUPABASE_URL: url });

    await expect(loadEnv()).rejects.toSatisfy(
      ({ message }: Error) =>
        message.includes("SUPABASE_URL: SUPABASE_URL must be") &&
        !message.includes(url),
    );
  });

  it("rejects a publishable key as SUPABASE_SECRET_KEY without repeating it", async () => {
    const key = "sb_publishable_realvalue";
    applyEnv({ ...BASE_ENV, SUPABASE_SECRET_KEY: key });

    await expect(loadEnv()).rejects.toSatisfy(
      ({ message }: Error) =>
        message.includes("SUPABASE_SECRET_KEY: SUPABASE_SECRET_KEY must") &&
        !message.includes(key),
    );
  });

  it("accepts a legacy secret key", async () => {
    applyEnv({
      ...BASE_ENV,
      SUPABASE_SECRET_KEY: "eyJhbGciOiJIUzI1NiJ9.e30.legacy",
    });

    await expect(loadEnv()).resolves.toBeDefined();
  });

  it("never includes the offending secret value in the thrown error", async () => {
    const secretValue = "whsec_super_secret_do_not_leak";
    applyEnv({
      ...BASE_ENV,
      CLERK_WEBHOOK_SIGNING_SECRET: `${secretValue}_placeholder`,
    });

    await expect(loadEnv()).rejects.toSatisfy((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      return !message.includes(secretValue);
    });
  });
});

describe("env in development", () => {
  it("doesn't check the form of the VAPID keys", async () => {
    applyEnv({ ...BASE_ENV, NODE_ENV: "development", VAPID_PUBLIC_KEY: "abc" });

    await expect(loadEnv()).resolves.toBeDefined();
  });

  it("accepts the documented localhost defaults", async () => {
    applyEnv({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://haccp:haccp@localhost:5432/haccp",
      REDIS_URL: "redis://localhost:6379",
      CLERK_SECRET_KEY: "sk_test_placeholder",
      CLERK_PUBLISHABLE_KEY: "pk_test_placeholder",
      CRON_SECRET: "dev-cron-secret",
    });

    const { env } = await loadEnv();

    expect(env.WEB_APP_URL).toBe("http://localhost:3000");
    expect(env.corsOrigins).toEqual(["http://localhost:3000"]);
  });
});
