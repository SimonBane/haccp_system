import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ENV_KEYS = [
  "VERCEL_ENV",
  "NEXT_PUBLIC_API_URL",
  "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
  "CLERK_SECRET_KEY",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
] as const;

const VALID_PRODUCTION_ENV = {
  VERCEL_ENV: "production",
  NEXT_PUBLIC_API_URL: "https://api.example.com",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_realvalue",
  CLERK_SECRET_KEY: "sk_live_realvalue",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_realvalue",
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: "B".repeat(87),
} as const;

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

describe("env when VERCEL_ENV=production", () => {
  it("accepts a fully valid production configuration", async () => {
    applyEnv(VALID_PRODUCTION_ENV);

    await expect(loadEnv()).resolves.toBeDefined();
  });

  it("rejects a missing NEXT_PUBLIC_API_URL (falls back to the localhost default)", async () => {
    applyEnv({ ...VALID_PRODUCTION_ENV, NEXT_PUBLIC_API_URL: undefined });

    await expect(loadEnv()).rejects.toThrow(/NEXT_PUBLIC_API_URL/);
  });

  it("rejects a localhost NEXT_PUBLIC_API_URL", async () => {
    applyEnv({
      ...VALID_PRODUCTION_ENV,
      NEXT_PUBLIC_API_URL: "http://localhost:3001",
    });

    await expect(loadEnv()).rejects.toThrow(/NEXT_PUBLIC_API_URL/);
  });

  it("rejects an insecure (http) public API URL", async () => {
    applyEnv({
      ...VALID_PRODUCTION_ENV,
      NEXT_PUBLIC_API_URL: "http://api.example.com",
    });

    await expect(loadEnv()).rejects.toThrow(/NEXT_PUBLIC_API_URL/);
  });

  it("rejects a missing Clerk publishable key", async () => {
    applyEnv({
      ...VALID_PRODUCTION_ENV,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: undefined,
    });

    await expect(loadEnv()).rejects.toThrow(
      /NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY/,
    );
  });

  it("rejects a missing Clerk secret key", async () => {
    applyEnv({ ...VALID_PRODUCTION_ENV, CLERK_SECRET_KEY: undefined });

    await expect(loadEnv()).rejects.toThrow(/CLERK_SECRET_KEY/);
  });

  it.each([
    ["missing", undefined],
    ["localhost", "http://localhost:54321"],
    ["insecure (http)", "http://project.supabase.co"],
    ["placeholder", "https://[project-ref].supabase.co"],
  ])("rejects a %s Supabase URL", async (_case, url) => {
    applyEnv({ ...VALID_PRODUCTION_ENV, NEXT_PUBLIC_SUPABASE_URL: url });

    await expect(loadEnv()).rejects.toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it.each([
    ["missing", undefined],
    ["placeholder", "changeme"],
  ])("rejects a %s Supabase publishable key", async (_case, key) => {
    applyEnv({
      ...VALID_PRODUCTION_ENV,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
    });

    await expect(loadEnv()).rejects.toThrow(
      /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/,
    );
  });

  it.each(["sb_secret_realvalue", "eyJhbGciOiJIUzI1NiJ9.e30.legacy"])(
    "refuses to ship %s to browsers, without repeating it",
    async (key) => {
      applyEnv({
        ...VALID_PRODUCTION_ENV,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
      });

      await expect(loadEnv()).rejects.toSatisfy(
        ({ message }: Error) =>
          message.includes("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") &&
          !message.includes(key),
      );
    },
  );

  it.each([
    ["missing", undefined],
    ["placeholder", "changeme"],
    ["cut-off", "B".repeat(86)],
    ["wrongly encoded", `${"B".repeat(86)}+`],
  ])("rejects a %s push public key", async (_case, key) => {
    applyEnv({ ...VALID_PRODUCTION_ENV, NEXT_PUBLIC_VAPID_PUBLIC_KEY: key });

    await expect(loadEnv()).rejects.toSatisfy((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      return (
        message.includes("NEXT_PUBLIC_VAPID_PUBLIC_KEY") &&
        (key === undefined || !message.includes(key))
      );
    });
  });

  it("never includes the offending secret value in the thrown error", async () => {
    const secretValue = "sk_super_secret_do_not_leak";
    applyEnv({
      ...VALID_PRODUCTION_ENV,
      CLERK_SECRET_KEY: `${secretValue}_placeholder`,
    });

    await expect(loadEnv()).rejects.toSatisfy((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      return !message.includes(secretValue);
    });
  });
});

describe("env outside of production (VERCEL_ENV unset)", () => {
  it("accepts the documented localhost defaults", async () => {
    applyEnv({});

    const { env } = await loadEnv();

    expect(env.NEXT_PUBLIC_API_URL).toBe("http://localhost:3001");
  });

  it("leaves the live connection unset without Supabase values", async () => {
    applyEnv({});

    const { env } = await loadEnv();

    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBeUndefined();
    expect(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBeUndefined();
  });

  it("leaves push unset without its key", async () => {
    applyEnv({});

    const { env } = await loadEnv();

    expect(env.NEXT_PUBLIC_VAPID_PUBLIC_KEY).toBeUndefined();
  });

  it("accepts a preview deploy without Clerk keys set", async () => {
    applyEnv({ VERCEL_ENV: "preview" });

    await expect(loadEnv()).resolves.toBeDefined();
  });
});
