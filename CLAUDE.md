# CLAUDE.md

HACCP checks for food-service sites: admins set up locations, equipment and checks; staff fill
them in from "Today". `apps/web` is Next.js 16, `apps/api` is Hono + Drizzle, `packages/shared`
holds the Zod schemas both use.

Lint, types and tests carry the architecture, so let them correct you: `pnpm turbo lint typecheck
test`, `pnpm format`, and `pnpm --filter @haccp/api test:integration` (after `pnpm docker:up`) for
anything that crosses the database, cache or Clerk.

- Migrations are generated: edit `apps/api/src/core/db/schema`, then `pnpm --filter @haccp/api
  db:generate --name <action>_<subject>`. Never write or edit the SQL.
- The libraries are newer than your training data. Check current docs (Context7, or
  `apps/web/node_modules/next/dist/docs`) before using an API you haven't seen used here.
- Tests are part of the change; a bug fix starts with one that fails.
- Comment only a non-obvious why, in one short line.
- Never commit to `main`; branch, and commit only when asked.
- Run the tests for what you changed, once. Run the full suite once at the end.
- For small changes, check your work once and stop.
- For anything risky or hard to undo, check as much as you need.
- Only do what I asked. If you notice other work worth doing, list it at the end and leave it alone.
