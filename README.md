# HACCP System

HACCP (Hazard Analysis and Critical Control Points) management platform for food-service
sites: an admin configures locations, equipment & areas and each location's versioned checks
with their schedules; staff fill those checks in from a daily "Today" checklist.

## Stack

- **Monorepo:** Turborepo + pnpm workspaces, Node 26, pnpm 10, TypeScript strict, Zod v4
- **Web:** Next.js 16 (App Router, React 19) + Tailwind v4 + shadcn — `apps/web`, port 3000
- **API:** Hono + `@hono/zod-openapi` REST API, Drizzle/Postgres, Redis — `apps/api`, port 3001
- **Shared:** `@haccp/shared` — Zod schemas + inferred types used by both apps

Deployed on Vercel (web and API as separate projects).

## Prerequisites

- Node.js 26
- pnpm 10+
- Docker (for local Postgres + Redis)

## Getting started

Copy the required environment files — see [Environment files](#environment-files) below for
what each variable needs:

```bash
cp apps/web/.env.example apps/web/.env.local
cp apps/api/.env.example apps/api/.env
touch apps/api/.env.local
```

Start local Postgres and Redis, then apply migrations:

```bash
pnpm docker:up
pnpm db:migrate
```

Install dependencies and start web + API + the shared package's build watcher:

```bash
pnpm install
pnpm dev
```

- Web: http://localhost:3000
- API health: http://localhost:3001/health (`{"status":"ok","database":"connected","redis":"connected"}`)
- API docs (Swagger UI, development only): http://localhost:3001/

## Environment files

Env files are git-ignored and required — the API's `dev`/`start`/`db:*` scripts load
`--env-file=.env --env-file=.env.local`, so **both files must exist in `apps/api/`** or the
process won't start.

| File                                   | Required for                                                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/api/.env.example` → `.env`       | `DATABASE_URL`, `DIRECT_DATABASE_URL`, `NODE_ENV`                                                                                                |
| `apps/api/.env.example` → `.env.local` | Local overrides (Docker URLs) and `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET` (`clerk env pull` from `apps/api`) |
| `apps/web/.env.example` → `.env.local` | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`                                                                   |

Non-empty placeholders are enough to boot, migrate and hit `/health`; real Clerk dev keys are
needed for any authenticated flow (everything except `/health`, `/webhooks` and dev docs sits
behind `requireAuth`).

In production, the API refuses to start and the web build fails if a public URL is missing,
points at `localhost`, uses `http://` instead of `https://`, or looks like a placeholder — see
`apps/api/src/env.ts` and `apps/web/src/env.ts`.

## Scripts

| Task                               | Command                                                                                                                                              |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dev (web + api + shared watch)     | `pnpm dev`                                                                                                                                           |
| Build / lint / typecheck all       | `pnpm build` \| `pnpm lint` \| `pnpm typecheck`                                                                                                      |
| Tests (no root script — use turbo) | `pnpm turbo test`                                                                                                                                    |
| One package's tests                | `pnpm --filter @haccp/api test`                                                                                                                      |
| Local Postgres 16 + Redis 7        | `pnpm docker:up` (creds `haccp/haccp/haccp`), `pnpm docker:down`, `pnpm docker:reset`                                                                |
| Migrations                         | `pnpm db:migrate`, `pnpm db:generate`, `pnpm db:studio`                                                                                              |
| Demo data for one org              | `pnpm --filter @haccp/api db:seed --org <org_…> [--days 60] [--reset]`                                                                               |
| Rebuild a recreated database       | `pnpm --filter @haccp/api db:restore [--seed] [--days 60] [--variant standard\|no-windows] [--reset]` — use `db:restore:supabase` for the hosted one |
| Format / check                     | `pnpm format` \| `pnpm format:check` (Prettier defaults)                                                                                             |
| Scope any turbo task               | `pnpm turbo build --filter=@haccp/web...`                                                                                                            |

## Notifications

A notification is saved with the change that caused it. After the commit it is pushed to the
person's registered devices, and their open apps are pinged through Supabase Realtime. To check
push on real phones, send a test notification to one active member of an organization:

```bash
pnpm --filter @haccp/api notify:test --org <org_…> --email <address>
```

`notify:test:supabase` does the same on the hosted database. Without push keys on the computer it
only saves the notification, and the hosted job pushes it within a minute. A local key pair goes in
`apps/api/.env.local` only: from `.env` or `.env.supabase`, `notify:test:supabase` would take
everyone's waiting pushes on the hosted database and have them refused. Open apps are pinged only
if the computer has `SUPABASE_URL` and `SUPABASE_SECRET_KEY`; without them they catch up within
5 minutes.

A Vercel preview saves notifications in the hosted database too, but never pushes them.

The hosted job is `supabase/notification-jobs.sql`: every minute it has the API turn check reminders
that are due into notifications, then send what is still waiting. Run it once per Supabase project,
after the API with `/internal/notifications/send` is deployed, with `<API_URL>` replaced and a vault
secret named `cron_secret` equal to the API's `CRON_SECRET`; change both together. The cron run
itself always succeeds, so check `net._http_response` for status 200 to see whether the job works.

`supabase/live-channel.sql` lets each person listen to their own pings, and nobody send any. Run it
once per Supabase project too.

The push variables of `apps/api` are optional locally (without them nothing is pushed) and
required in production: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:`
address or the app's https address). Make a pair with `pnpm dlx web-push generate-vapid-keys`;
local and hosted pairs differ. `apps/web` needs the same `VAPID_PUBLIC_KEY` as
`NEXT_PUBLIC_VAPID_PUBLIC_KEY`.

The live variables are also optional locally (without them the app refreshes every 30 seconds) and
required in production: `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (`sb_secret_...`) for `apps/api`,
`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`) for
`apps/web`.

## Project structure

```
apps/
  web/                 Next.js 16 frontend (App Router)
  api/                 Hono REST API (mobile-ready)
packages/
  shared/              Shared Zod schemas and inferred types
  typescript-config/   Shared TypeScript configs
  eslint-config/       Shared ESLint configs
supabase/              Config and SQL run by hand — hosted Postgres (local dev uses docker-compose)
e2e/                   Playwright smoke suite
```

## CI

`.github/workflows/ci.yml` runs on every PR to `main`: lint, format check, typecheck, build (api,
web), unit tests, integration tests (real Postgres + Redis) and migration drift validation.
`.github/workflows/pr-conventions.yml` checks the branch, title and commit names. The browser
smoke and regression jobs are switched off for now (`if: false`).
`.github/workflows/migrate.yml` applies migrations on push to `main`.
