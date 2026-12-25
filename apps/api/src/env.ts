import { z } from "zod";

const PLACEHOLDER_PATTERN =
  /\[[a-z-]+\]|changeme|placeholder|your[-_]?password/i;
const LOCALHOST_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);

export function parseCorsOrigins(value: string | undefined): string[] {
  const origins = (value ?? "http://localhost:3000")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  return origins.length > 0 ? origins : ["http://localhost:3000"];
}

function isProductionUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !LOCALHOST_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

function isPlaceholder(value: string): boolean {
  return PLACEHOLDER_PATTERN.test(value);
}

// Push services refuse a subject they can't use to reach us.
function isContactAddress(value: string): boolean {
  return /^mailto:[^\s@]+@[^\s@]+$/.test(value) || isProductionUrl(value);
}

// Characters of base64url without padding; a cut-off key fails only when a push is sent.
const VAPID_KEY_LENGTHS = { VAPID_PUBLIC_KEY: 87, VAPID_PRIVATE_KEY: 43 };

const envSchema = z
  .object({
    API_PORT: z.coerce.number().default(3001),
    CORS_ORIGIN: z.string().default("http://localhost:3000"),
    DATABASE_URL: z.url(),
    DIRECT_DATABASE_URL: z.url().optional(),
    CLERK_SECRET_KEY: z.string().min(1),
    CLERK_PUBLISHABLE_KEY: z.string().min(1),
    CLERK_WEBHOOK_SIGNING_SECRET: z.string().min(1).optional(),
    CRON_SECRET: z.string().min(1),
    VAPID_PUBLIC_KEY: z.string().min(1).optional(),
    VAPID_PRIVATE_KEY: z.string().min(1).optional(),
    VAPID_SUBJECT: z.string().min(1).optional(),
    SUPABASE_URL: z.url().optional(),
    SUPABASE_SECRET_KEY: z.string().min(1).optional(),
    WEB_APP_URL: z.url().default("http://localhost:3000"),
    REDIS_URL: z.string().regex(/^rediss?:\/\//, {
      error: "REDIS_URL must be a redis:// or rediss:// URL",
    }),
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),
    VERCEL_ENV: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== "production") {
      return;
    }

    if (!isProductionUrl(data.WEB_APP_URL) || isPlaceholder(data.WEB_APP_URL)) {
      ctx.addIssue({
        code: "custom",
        path: ["WEB_APP_URL"],
        message: "WEB_APP_URL must be a non-localhost https URL in production",
      });
    }

    for (const origin of parseCorsOrigins(data.CORS_ORIGIN)) {
      if (!isProductionUrl(origin) || isPlaceholder(origin)) {
        ctx.addIssue({
          code: "custom",
          path: ["CORS_ORIGIN"],
          message:
            "CORS_ORIGIN must list only non-localhost https origins in production",
        });
        break;
      }
    }

    if (isPlaceholder(data.DATABASE_URL)) {
      ctx.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message:
          "DATABASE_URL must not contain a placeholder value in production",
      });
    }

    if (isPlaceholder(data.REDIS_URL)) {
      ctx.addIssue({
        code: "custom",
        path: ["REDIS_URL"],
        message: "REDIS_URL must not contain a placeholder value in production",
      });
    } else {
      const redisHost = data.REDIS_URL.replace(
        /^rediss?:\/\/(?:[^@/]*@)?/,
        "",
      ).split(/[:/]/)[0];
      if (redisHost && LOCALHOST_HOSTS.has(redisHost)) {
        ctx.addIssue({
          code: "custom",
          path: ["REDIS_URL"],
          message: "REDIS_URL must not point to localhost in production",
        });
      }
    }

    if (!data.CLERK_WEBHOOK_SIGNING_SECRET) {
      ctx.addIssue({
        code: "custom",
        path: ["CLERK_WEBHOOK_SIGNING_SECRET"],
        message: "CLERK_WEBHOOK_SIGNING_SECRET is required in production",
      });
    } else if (isPlaceholder(data.CLERK_WEBHOOK_SIGNING_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: ["CLERK_WEBHOOK_SIGNING_SECRET"],
        message:
          "CLERK_WEBHOOK_SIGNING_SECRET must not contain a placeholder value in production",
      });
    }

    if (isPlaceholder(data.CLERK_SECRET_KEY)) {
      ctx.addIssue({
        code: "custom",
        path: ["CLERK_SECRET_KEY"],
        message:
          "CLERK_SECRET_KEY must not contain a placeholder value in production",
      });
    }

    if (isPlaceholder(data.CLERK_PUBLISHABLE_KEY)) {
      ctx.addIssue({
        code: "custom",
        path: ["CLERK_PUBLISHABLE_KEY"],
        message:
          "CLERK_PUBLISHABLE_KEY must not contain a placeholder value in production",
      });
    }

    if (isPlaceholder(data.CRON_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: ["CRON_SECRET"],
        message:
          "CRON_SECRET must not contain a placeholder value in production",
      });
    }

    for (const name of ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"] as const) {
      const key = data[name];
      const length = VAPID_KEY_LENGTHS[name];
      if (!key) {
        ctx.addIssue({
          code: "custom",
          path: [name],
          message: `${name} is required in production`,
        });
      } else if (isPlaceholder(key)) {
        ctx.addIssue({
          code: "custom",
          path: [name],
          message: `${name} must not contain a placeholder value in production`,
        });
      } else if (key.length !== length || !/^[\w-]+$/.test(key)) {
        ctx.addIssue({
          code: "custom",
          path: [name],
          message: `${name} must be ${length} base64url characters in production`,
        });
      }
    }

    if (!data.VAPID_SUBJECT) {
      ctx.addIssue({
        code: "custom",
        path: ["VAPID_SUBJECT"],
        message: "VAPID_SUBJECT is required in production",
      });
    } else if (
      !isContactAddress(data.VAPID_SUBJECT) ||
      isPlaceholder(data.VAPID_SUBJECT)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["VAPID_SUBJECT"],
        message:
          "VAPID_SUBJECT must be a mailto: address or a non-localhost https URL in production",
      });
    }

    if (!data.SUPABASE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["SUPABASE_URL"],
        message: "SUPABASE_URL is required in production",
      });
    } else if (
      !isProductionUrl(data.SUPABASE_URL) ||
      isPlaceholder(data.SUPABASE_URL)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["SUPABASE_URL"],
        message: "SUPABASE_URL must be a non-localhost https URL in production",
      });
    }

    if (!data.SUPABASE_SECRET_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["SUPABASE_SECRET_KEY"],
        message: "SUPABASE_SECRET_KEY is required in production",
      });
    } else if (isPlaceholder(data.SUPABASE_SECRET_KEY)) {
      ctx.addIssue({
        code: "custom",
        path: ["SUPABASE_SECRET_KEY"],
        message:
          "SUPABASE_SECRET_KEY must not contain a placeholder value in production",
      });
    } else if (data.SUPABASE_SECRET_KEY.startsWith("sb_publishable_")) {
      ctx.addIssue({
        code: "custom",
        path: ["SUPABASE_SECRET_KEY"],
        message:
          "SUPABASE_SECRET_KEY must not be the publishable key in production",
      });
    }
  });

// Issue messages are built above without echoing the offending value, so a thrown
// ZodError never carries a secret into logs or the startup error output.
function formatEnvError(error: z.ZodError): string {
  const issues = error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");
  return `Invalid environment configuration: ${issues}`;
}

function parseEnv() {
  try {
    return envSchema.parse({
      API_PORT: process.env.API_PORT,
      CORS_ORIGIN: process.env.CORS_ORIGIN,
      DATABASE_URL: process.env.DATABASE_URL,
      DIRECT_DATABASE_URL: process.env.DIRECT_DATABASE_URL,
      CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY,
      CLERK_PUBLISHABLE_KEY: process.env.CLERK_PUBLISHABLE_KEY,
      CLERK_WEBHOOK_SIGNING_SECRET: process.env.CLERK_WEBHOOK_SIGNING_SECRET,
      CRON_SECRET: process.env.CRON_SECRET,
      VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
      VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
      VAPID_SUBJECT: process.env.VAPID_SUBJECT,
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
      WEB_APP_URL: process.env.WEB_APP_URL,
      REDIS_URL: process.env.REDIS_URL,
      NODE_ENV: process.env.NODE_ENV,
      VERCEL_ENV: process.env.VERCEL_ENV,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new Error(formatEnvError(error), { cause: error });
    }
    throw error;
  }
}

const parsedEnv = parseEnv();

export const env = {
  ...parsedEnv,
  corsOrigins: parseCorsOrigins(parsedEnv.CORS_ORIGIN),
  /** A Vercel preview: runs like production, on the live database. */
  isPreview: parsedEnv.VERCEL_ENV === "preview",
};
