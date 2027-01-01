import path from "node:path";
import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
// Side-effect import: throws before the config below is evaluated if a
// production deploy is missing a required env var, failing the build early.
import "./src/env.ts";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  reactCompiler: true,
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@haccp/shared"],
  // Off, or `next dev` writes its own instructions to apps/web/AGENTS.md.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // On, every page carries its data twice: once more for a cache that the kept screens don't need.
    cachedNavigations: false,
  },
  serverExternalPackages: ["@react-pdf/renderer", "fontkit"],
  // The journal PDF reads its fonts from disk, which file tracing cannot see on its own.
  outputFileTracingIncludes: {
    // Keys are globs, so the route's [locale] segment is matched with a wildcard.
    "/*/records/print/pdf": [
      "./node_modules/@fontsource/noto-sans/files/noto-sans-{latin,cyrillic}-{400,600,700}-normal.woff",
      "./node_modules/@fontsource/noto-sans-math/files/noto-sans-math-latin-400-normal.woff",
    ],
  },
  env: {
    NEXT_PUBLIC_VERCEL_ENV: process.env.VERCEL_ENV,
  },
  turbopack: {
    root: path.resolve(process.cwd(), "../.."),
  },
};

export default withSentryConfig(withNextIntl(nextConfig), {
  org: "simeon-banev",
  project: "haccp-web",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  tunnelRoute: "/monitoring",
});
