# Staff Without App Access Implementation Plan (PR 1 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an admin keep staff in the Employees list who never use the app — no email needed — give them a position, and give any of them app access later.

**Architecture:** Staff with and without access stay in the same `users` + `organization_memberships` rows. `users.email` becomes nullable and a `position` column lands on the membership. The stored `draft | invited | active` statuses do not change; `draft` simply reads as "no app access". Giving access later sets the email (re-pointing the membership at an existing user when that email is already on the app) and then runs today's invitation flow.

**Tech Stack:** Zod v4 (`@haccp/shared`), Drizzle + Postgres, Hono + `@hono/zod-openapi`, Next.js 16 / React 19, react-hook-form, next-intl, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-staff-hygiene-checks-design.md` — section "PR 1 — Employees without app access". PR 2 (staff forms) and PR 3 (employee documents) get their own plans.

## Global Constraints

- Branch `feat/staff-without-access` from an up-to-date `main`; never commit on `main`.
- Commits are Conventional Commits, authored by the user only: no `Co-Authored-By` trailer, no Claude attribution in the PR. Run the commit steps only once the user has agreed to commits for this execution.
- The PR body must name its Linear `HACCP-*` issue — ask the user for the id before opening it.
- Migrations are generated, never hand-written: `pnpm --filter @haccp/api db:generate --name <action>_<subject>`, then `db:migrate`; commit schema, `.sql` and `meta/` together. Check the effective `DATABASE_URL` is the local Docker one (`apps/api/.env.local` wins) before migrating.
- Stored membership `status` values stay `draft | invited | active`. No data migration.
- Staff without access are stored with role `org:employee`.
- Non-admins still need at least one location (`needsLocationSelection`, unchanged).
- Position: optional free text, trimmed, at most **100** characters; empty means none (`null`).
- `users.email` stays unique globally on `lower(email)`; nulls are not compared.
- Every user-facing string goes into **both** `apps/web/messages/en.json` and `apps/web/messages/bg.json`, keeping key parity.
- Web UI composes `@/components/ui/*` only; dialogs stay mounted.
- After editing `@haccp/shared`, run `pnpm --filter @haccp/shared build` before running `tsc` or `vitest` directly in an app.
- API imports use explicit `.js` extensions. Never run repo-wide `pnpm format`.
- Comments: one short line, only for a non-obvious why.

## Review Focus

1. **Two staff with the same name and no email in one organisation** — both are created; nothing treats name or a missing email as a key. (Task 3)
2. **A new Clerk user signs in while no-email staff exist** — just-in-time provisioning must never attach them to a no-email row. (Task 3)
3. **Inviting someone who has no email, without sending one** — a 400 with `EMPLOYEE_EMAIL_REQUIRED`, no Clerk call, still `draft`. (Task 4)
4. **Giving access with an email that differs only by case from an existing user's** (`Ivan@Shop.bg` vs `ivan@shop.bg`) — the membership is re-pointed, not a 500 from the unique index. (Task 4)
5. **Clerk fails while sending the invitation after the email was saved** — the error surfaces, the employee keeps the email and stays `draft`, and a retry works. (Task 4)

---

## File map

| File | Change |
|---|---|
| `packages/shared/src/schemas/fields.ts` | `employeePositionSchema`, `EMPLOYEE_POSITION_MAX_LENGTH` |
| `packages/shared/src/schemas/user.ts` | `userResponseSchema.email` nullable |
| `packages/shared/src/schemas/employee.ts` | optional email, `position`, `inviteEmployeeSchema` |
| `packages/shared/src/schemas/error.ts` | `EMPLOYEE_EMAIL_REQUIRED` |
| `packages/shared/src/index.ts` | re-export the new names (explicit barrel) |
| `packages/shared/src/schemas/employee.test.ts` | new |
| `apps/api/src/core/db/schema/users.ts`, `organization-memberships.ts` | nullable email, `position` + length check |
| `apps/api/drizzle/0001_allow_staff_without_email.sql` + `meta/` | generated |
| `apps/api/src/modules/users/user.service.ts`, `user.repository.ts` | email-less draft user, `deleteById` |
| `apps/api/src/modules/employees/employee.access.ts` | new — setting an email, re-pointing |
| `apps/api/src/modules/employees/employee.{service,repository,mapper,routes}.ts` | create / update / invite changes |
| `apps/api/src/modules/employees/employee.service.test.ts` | new cases |
| `apps/api/tests/integration/employee-without-access.integration.test.ts` | new |
| `apps/api/tests/integration/db-constraints.integration.test.ts` | position check |
| `apps/web/src/features/employees/{utils,presentation,employee-form,employees-manager}.tsx?` | null email, position, access switch |
| `apps/web/src/features/employees/data-table/{columns,mobile-card,row-actions}.ts(x)` | "App access" column |
| `apps/web/src/features/employees/hooks/use-employees-mutations.ts` | invite takes a body |
| `apps/web/src/lib/api/error-presentation.ts` | map the new code |
| `apps/web/messages/{en,bg}.json` | new and changed strings |

---

### Task 1: Shared schemas

**Files:**
- Modify: `packages/shared/src/schemas/fields.ts`, `user.ts`, `employee.ts`, `error.ts`, `packages/shared/src/index.ts`
- Test: `packages/shared/src/schemas/employee.test.ts` (create)

**Interfaces:**
- Produces:
  - `EMPLOYEE_POSITION_MAX_LENGTH = 100`
  - `employeePositionSchema` — `z.string().trim().max(100)`
  - `userResponseSchema.email: string | null`
  - `employeeResponseSchema` — `email: string | null`, new `position: string | null`
  - `createEmployeeSchema` — `email?: string`, `position?: string`, `role` defaults to `ORG_ROLE.EMPLOYEE`, rest unchanged
  - `updateEmployeeProfileSchema` — gains `position?: string | null`
  - `inviteEmployeeSchema = z.object({ email: trimmedEmailSchema.optional(), role: orgRoleSchema.optional() })`, type `InviteEmployeeInput`
  - `API_ERROR_CODE.EMPLOYEE_EMAIL_REQUIRED = "EMPLOYEE_EMAIL_REQUIRED"`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from "vitest";
import { ORG_ROLE, createEmployeeSchema, inviteEmployeeSchema, updateEmployeeProfileSchema } from "../index.js";

const LOCATION = "7b0e5a0e-3c58-4a53-9a7e-2f1d4b6c8e10";
const base = { firstName: "Иван", lastName: "Петров", locationIds: [LOCATION] };
const rules = (input: unknown) =>
  createEmployeeSchema.safeParse(input).error?.issues.map((i) => [i.path.join("."), (i as { params?: { rule?: string } }).params?.rule]);

describe("createEmployeeSchema", () => {
  it("accepts staff with no email and defaults the role to employee", () => {
    expect(createEmployeeSchema.parse(base)).toMatchObject({ role: ORG_ROLE.EMPLOYEE });
  });
  it("needs an email to invite", () => {
    expect(rules({ ...base, inviteNow: true })).toContainEqual(["email", "emailRequiredForAccess"]);
  });
  it("needs an email for an admin", () => {
    expect(rules({ ...base, role: ORG_ROLE.ADMIN, locationIds: [] })).toContainEqual(["email", "emailRequiredForAccess"]);
  });
  it("still needs a location for a non-admin", () => {
    expect(rules({ ...base, locationIds: [] })).toContainEqual(["locationIds", "locationsRequired"]);
  });
  it("trims a position and rejects one over 100 characters", () => {
    expect(createEmployeeSchema.parse({ ...base, position: "  Месар " }).position).toBe("Месар");
    expect(createEmployeeSchema.safeParse({ ...base, position: "x".repeat(101) }).success).toBe(false);
  });
});

describe("updateEmployeeProfileSchema", () => {
  it("accepts a position alone, including null to clear it", () => {
    expect(updateEmployeeProfileSchema.safeParse({ position: "Продавач" }).success).toBe(true);
    expect(updateEmployeeProfileSchema.safeParse({ position: null }).success).toBe(true);
  });
});

describe("inviteEmployeeSchema", () => {
  it("accepts an empty body, and rejects a malformed email", () => {
    expect(inviteEmployeeSchema.safeParse({}).success).toBe(true);
    expect(inviteEmployeeSchema.safeParse({ email: "nope" }).success).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @haccp/shared exec vitest run src/schemas/employee.test.ts`
Expected: FAIL — `inviteEmployeeSchema` is not exported; email is required.

- [ ] **Step 3: Implement the schema changes listed under Produces**

The "needs an email" rule is one `check` on `createEmployeeSchema`, next to the existing locations check: push `{ code: "custom", path: ["email"], params: { rule: "emailRequiredForAccess" }, message: "An email is required to give app access." }` when `email` is absent and (`inviteNow` is true or `role` is `ORG_ROLE.ADMIN`). `updateEmployeeProfileSchema`'s existing "at least one field" refine must count `position: null` as provided. Add each new export to `packages/shared/src/index.ts`.

- [ ] **Step 4: Run to verify it passes, then build**

Run: `pnpm --filter @haccp/shared test && pnpm --filter @haccp/shared build`
Expected: PASS; build clean. (Apps will not typecheck until Tasks 3 and 5 — expected.)

- [ ] **Step 5: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): let employees have no email and carry a position"
```

---

### Task 2: Database — nullable email, membership position

**Files:**
- Modify: `apps/api/src/core/db/schema/users.ts`, `apps/api/src/core/db/schema/organization-memberships.ts`
- Create (generated): `apps/api/drizzle/0001_allow_staff_without_email.sql`, `apps/api/drizzle/meta/*`
- Test: `apps/api/tests/integration/db-constraints.integration.test.ts`

**Interfaces:**
- Produces: `users.email: string | null`; `organizationMemberships.position: string | null` with check `organization_memberships_position_length` — `position IS NULL OR char_length(position) BETWEEN 1 AND 100`.

- [ ] **Step 1: Write the failing constraint tests** in `db-constraints.integration.test.ts`, following the file's existing direct-insert style:

  - `"lets two users have no email"` — insert two `users` rows with `email: null`; both succeed.
  - `"rejects an empty position"` and `"rejects a position over 100 characters"` — updating a membership's `position` to `""` / `"x".repeat(101)` rejects with `PG_ERROR` check violation; `"Месар"` succeeds.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm docker:up && pnpm --filter @haccp/api test:integration -- db-constraints`
Expected: FAIL — `email` violates not-null; `position` does not exist.

- [ ] **Step 3: Edit the schema** — drop `.notNull()` from `users.email`; add `position: text("position")` to memberships and the check above (same style as `forms_name_length`, with a "Same limit as EMPLOYEE_POSITION_MAX_LENGTH in @haccp/shared." comment).

- [ ] **Step 4: Generate and apply**

Run: `pnpm --filter @haccp/api db:generate --name allow_staff_without_email && pnpm --filter @haccp/api db:migrate`
Expected: one new file `0001_allow_staff_without_email.sql` containing only `ALTER COLUMN "email" DROP NOT NULL`, `ADD COLUMN "position"` and the check. If it contains anything else, stop — the snapshot has drifted.

- [ ] **Step 5: Run to verify it passes**

Run: `pnpm --filter @haccp/api test:integration -- db-constraints`
Expected: PASS. (The API will not typecheck until Task 3 — expected.)

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/core/db/schema apps/api/drizzle apps/api/tests/integration/db-constraints.integration.test.ts
git commit -m "feat(db): allow users without email and add membership position"
```

---

### Task 3: API — create and list staff without an email

**Files:**
- Modify: `apps/api/src/modules/users/user.service.ts`, `apps/api/src/modules/employees/employee.service.ts`, `employee.mapper.ts`, `employee.invitations.ts`
- Test: `apps/api/src/modules/employees/employee.service.test.ts`, `apps/api/tests/integration/employee-without-access.integration.test.ts` (create), `apps/api/tests/integration/provisioning-jit.integration.test.ts`

**Interfaces:**
- Consumes: Task 1 schemas, Task 2 columns.
- Produces:
  - `userService.ensureDraftUser(db, input: { email?: string | null; firstName?: string; lastName?: string })` — with no email it **always inserts** a new row (`email: null`); with one it behaves as today.
  - `toEmployeeResponse` returns `email: string | null` and `position: string | null`.
  - `normalizePosition(value: string | null | undefined): string | null` exported from `employee.mapper.ts` — trims; empty becomes `null`.
  - `POST /employees` stores `position` and accepts a missing email.

- [ ] **Step 1: Write the failing integration tests** in the new file, using `seedOrganization`, `apiRequest`, `asAdmin`, `clerkFake` as `employee-profile.integration.test.ts` does:

```ts
const staff = (over = {}) => ({ firstName: "Иван", lastName: "Петров", position: "Месар", locationIds: [org.locations.main.id], ...over });
const post = (body: unknown) => apiRequest("/employees", { method: "POST", actor: asAdmin(org), body: JSON.stringify(body) });

it("creates staff with no email as a draft employee", async () => {
  const res = await post(staff());
  expect(res.status).toBe(201);
  expect(await res.json()).toMatchObject({ email: null, position: "Месар", status: "draft", role: "org:employee", locationIds: [org.locations.main.id] });
  expect(clerkFake.client.organizations.createOrganizationInvitation).not.toHaveBeenCalled();
});

it("creates two people with the same name and no email", async () => {
  const [a, b] = [await post(staff()), await post(staff())];
  expect([a.status, b.status]).toEqual([201, 201]);
  expect((await a.json()).id).not.toBe((await b.json()).id);
});

it("stores a blank position as none", async () => {
  expect((await (await post(staff({ position: "   " }))).json()).position).toBeNull();
});

it("refuses to invite on create without an email", async () => {
  expect((await post(staff({ inviteNow: true }))).status).toBe(400);
});

it("lists staff with and without an email together", async () => {
  await post(staff());
  const list = await (await apiRequest("/employees", { actor: asAdmin(org) })).json();
  expect(list.items.map((e: { email: string | null }) => e.email)).toEqual(expect.arrayContaining([null, org.admin.email]));
});
```

Match the status code of the existing create route (use whatever `employee-administration-contract.integration.test.ts` asserts for a successful create).

Add to `provisioning-jit.integration.test.ts`: `"does not attach a new sign-in to staff who have no email"` — seed a no-email draft membership, sign in as a brand-new Clerk user of the same org (`clerkFake.setUser`), hit any protected route, then assert the draft row's `user_id` and `status` are unchanged and the new user got their own membership.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @haccp/shared build && pnpm --filter @haccp/api test:integration -- employee-without-access provisioning-jit`
Expected: FAIL — typecheck errors on `user.email` being nullable, then 400 on create.

- [ ] **Step 3: Implement**

  - `ensureDraftUser` as in Produces.
  - `createDraftEmployee` passes `input.email` only when present and writes `position: normalizePosition(input.position)`.
  - `InviteEmployeeParams.email` stays `string`; every caller narrows first. In `create`, `inviteNow` with no email cannot reach the service (schema), so assert with a `ValidationError` coded `EMPLOYEE_EMAIL_REQUIRED` rather than a non-null `!`.
  - Null-safe comparisons in `updateProfile`: compare `email` against `detail.user.email` with a helper that treats `null` as "no email" instead of calling `normalizeEmail(null)`.
  - Mapper: `position: membership.position ?? null`.
  - Leave `findMembershipContextByEmail` and `findByEmail` as they are: `lower(NULL) = …` never matches.

- [ ] **Step 4: Add unit cases** to `employee.service.test.ts` (`describe("employeeService.create")`, mocked boundaries like the file's other suites): creates without calling `issueMembershipInvitation` when there is no email; passes `position: null` for a blank position.

- [ ] **Step 5: Run to verify it passes**

Run: `pnpm --filter @haccp/api typecheck && pnpm --filter @haccp/api test && pnpm --filter @haccp/api test:integration -- employee-without-access provisioning-jit employee-`
Expected: PASS, including the pre-existing employee suites.

- [ ] **Step 6: Commit**

```bash
git add apps/api
git commit -m "feat(employees): create staff without an email"
```

---

### Task 4: API — edit position, give access later

**Files:**
- Create: `apps/api/src/modules/employees/employee.access.ts`
- Modify: `apps/api/src/modules/employees/employee.service.ts`, `employee.repository.ts`, `employee.routes.ts`, `apps/api/src/modules/users/user.repository.ts`
- Test: `apps/api/src/modules/employees/employee.service.test.ts`, `apps/api/tests/integration/employee-without-access.integration.test.ts`

**Interfaces:**
- Consumes: `normalizePosition`, `inviteEmployeeSchema`, `API_ERROR_CODE.EMPLOYEE_EMAIL_REQUIRED`.
- Produces:
  - `userRepository.deleteById(db: DbClient, userId: string): Promise<void>`
  - `employeeRepository.existsByOrganizationAndUser(db: DbClient, organizationId: string, userId: string): Promise<boolean>` — counts removed memberships too.
  - `assignEmployeeEmail(tx: DbClient, params: { organizationId: string; detail: EmployeeDetail; email: string }): Promise<EmployeeDetail>` in `employee.access.ts`.
  - `employeeService.updateProfile` accepts `position` for any status.
  - `employeeService.invite(db, organizationId, clerkOrgId, inviterUserId, orgLocale, actorUserDbId, membershipId, input: InviteEmployeeInput, tenantLocations)`.
  - `POST /employees/{id}/invite` takes an optional JSON body validated by `inviteEmployeeSchema`.

**`assignEmployeeEmail` rules** (the one algorithm the tests do not fully pin):

1. `existing = userRepository.findByEmail(tx, email)`.
2. No `existing`, or `existing.id === detail.user.id` → `userService.updateProfile(tx, detail.user.id, { email })`; return the detail with the updated user.
3. `existing` is someone else, and `detail.user` is a placeholder (`email === null && clerkUserId === null`):
   - if `existsByOrganizationAndUser(tx, organizationId, existing.id)` → `ConflictError("An employee with this email already exists", { code: API_ERROR_CODE.EMPLOYEE_EMAIL_EXISTS })`;
   - else `updateByIdAndOrganization(tx, organizationId, membershipId, { userId: existing.id })`, then `userRepository.deleteById(tx, detail.user.id)`; return the detail with `user: existing`. The membership id does not change.
4. `existing` is someone else and `detail.user` is not a placeholder → the same `ConflictError` (today's behaviour).

- [ ] **Step 1: Write the failing integration tests** (append to `employee-without-access.integration.test.ts`; `addStaff()` creates a no-email draft through `POST /employees` and returns the body):

```ts
const patch = (id: string, body: unknown) => apiRequest(`/employees/${id}/profile`, { method: "PATCH", actor: asAdmin(org), body: JSON.stringify(body) });
const invite = (id: string, body?: unknown) => apiRequest(`/employees/${id}/invite`, { method: "POST", actor: asAdmin(org), body: body === undefined ? undefined : JSON.stringify(body) });
const invitations = () => clerkFake.client.organizations.createOrganizationInvitation.mock.calls.length;

it("changes the position of an active employee", async () => {
  const res = await patch(org.employee.membershipId, { position: "Управител" });
  expect(res.status).toBe(200);
  expect((await res.json()).position).toBe("Управител");
});

it("still refuses name changes for an active employee", async () => {
  expect((await patch(org.employee.membershipId, { position: "Управител", firstName: "X" })).status).toBe(400);
});

it("refuses to invite staff with no email when none is sent", async () => {
  const s = await addStaff();
  const before = invitations();
  const res = await invite(s.id);
  expect(res.status).toBe(400);
  expect((await res.json()).error).toBe("EMPLOYEE_EMAIL_REQUIRED");
  expect(invitations()).toBe(before);
});

it("gives access: sets the email and role, then invites", async () => {
  const s = await addStaff();
  const res = await invite(s.id, { email: "Ivan@Shop.bg", role: "org:admin" });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ id: s.id, email: "ivan@shop.bg", role: "org:admin", status: "invited" });
});

it("re-points to an existing user whose email differs only by case, keeping the membership id", async () => {
  const other = await seedOrganization(db, { slug: "other" });
  const s = await addStaff();
  const res = await invite(s.id, { email: other.employee.email.toUpperCase() });
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.id).toBe(s.id);
  expect(body.user.id).toBe(other.employee.userId);
  expect(await db.select().from(users).where(eq(users.id, s.user.id))).toHaveLength(0);
});

it("refuses an email that already belongs to an employee here", async () => {
  const s = await addStaff();
  expect((await invite(s.id, { email: org.employee.email })).status).toBe(409);
});

it("keeps the email and stays draft when Clerk fails, and a retry works", async () => {
  const s = await addStaff();
  clerkFake.setMode("*", "retryable");
  expect((await invite(s.id, { email: "retry@shop.bg" })).status).toBe(503);
  clerkFake.setMode("*", "success");
  const after = await invite(s.id);
  expect(await after.json()).toMatchObject({ email: "retry@shop.bg", status: "invited" });
});
```

An `AppError`'s code is the response's `error` field. If the Clerk fake cannot fail `createOrganizationInvitation` through `setMode`, make that one mock reject for the call instead.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @haccp/api test:integration -- employee-without-access`
Expected: FAIL — position on an active employee returns 400; invite ignores its body.

- [ ] **Step 3: Implement `updateProfile` position handling**

`position` (normalised with `normalizePosition`) is written with `updateByIdAndOrganization`. The "Only draft or invited employees…" error now fires only when an active employee's request carries `email`, `firstName`, `lastName` or `role`. A position-only change never reissues an invitation.

- [ ] **Step 4: Implement `assignEmployeeEmail`, the two repository methods, and route `updateProfile`'s email change through it** (inside the existing transaction, keeping the `mapDbMutationError` unique → `EMPLOYEE_EMAIL_EXISTS` translation).

- [ ] **Step 5: Implement `invite` with a body**

Order: load detail → status must be `draft` (existing error) → refuse a self role change like `updateProfile` does → in one transaction apply `input.email` via `assignEmployeeEmail` and `input.role` via `updateByIdAndOrganization` → if the resulting user has no email, throw `ValidationError("An email is required to give app access", { code: API_ERROR_CODE.EMPLOYEE_EMAIL_REQUIRED })` → `issueMembershipInvitation` → `membershipCache.invalidate(clerkOrgId, user.clerkUserId)` for the user the membership now points at. The route passes `c.req.valid("json")`; an absent body is `{}`.

- [ ] **Step 6: Add unit cases** to `employee.service.test.ts`: `invite` throws `EMPLOYEE_EMAIL_REQUIRED` and never calls `issueMembershipInvitation` when no email exists or is given; `updateProfile` with only `position` on an invited employee does not reissue.

- [ ] **Step 7: Run to verify it passes**

Run: `pnpm --filter @haccp/api typecheck && pnpm --filter @haccp/api test && pnpm --filter @haccp/api test:integration`
Expected: PASS — the whole integration suite, since invite and profile contracts changed.

- [ ] **Step 8: Commit**

```bash
git add apps/api
git commit -m "feat(employees): edit position and give app access later"
```

---

### Task 5: Web — list shows access, position and email-less staff

**Files:**
- Modify: `apps/web/src/features/employees/utils.ts`, `presentation.tsx`, `data-table/columns.tsx`, `data-table/mobile-card.tsx`, `data-table/data.tsx` (only if its search reads `email`), `employees-manager.tsx` (delete dialog), `apps/web/messages/en.json`, `apps/web/messages/bg.json`
- Test: `apps/web/src/features/employees/utils.test.ts`

**Interfaces:**
- Consumes: `EmployeeResponse` with `email: string | null`, `position: string | null`.
- Produces (in `utils.ts`):
  - `displayName(employee): string` — name, else email, else `""`.
  - `employeeSubtitle(employee): string` — `position` and `email` that exist, joined with `" · "`.
  - `hasAppAccess(employee): boolean` — `status !== "draft"`.

**Copy** (`EmployeesPage`):

| Key | en | bg |
|---|---|---|
| `columns.status` | App access | Достъп до приложението |
| `status.draft` | None | Няма |
| `status.invited` | Invited | Поканен |
| `status.active` | Active | Активен |
| `description` | Keep your staff list and choose who can use the app. | Поддържайте списък на персонала и изберете кой да използва приложението. |
| `deleteDialog.confirm` | Delete {name}? This cannot be undone. | Изтриване на {name}? Действието е необратимо. |

Keep the existing bg strings for `status.invited` / `status.active` if they already read naturally.

- [ ] **Step 1: Write the failing tests** in `utils.test.ts`:

```ts
it("subtitles with position and email, whichever exist", () => {
  expect(employeeSubtitle(employee({ position: "Месар", email: "i@shop.bg" }))).toBe("Месар · i@shop.bg");
  expect(employeeSubtitle(employee({ position: null, email: null }))).toBe("");
});
it("names someone with no name or email as empty, and gives '?' initials", () => {
  const nobody = employee({ firstName: "", lastName: "", email: null });
  expect(displayName(nobody)).toBe("");
  expect(initials(nobody)).toBe("?");
});
it("treats only draft as no app access", () => {
  expect(["draft", "invited", "active"].map((status) => hasAppAccess(employee({ status })))).toEqual([false, true, true]);
});
```

Use the file's existing employee factory; add `position` to it.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @haccp/web exec vitest run src/features/employees/utils.test.ts`
Expected: FAIL — `employeeSubtitle` is not exported.

- [ ] **Step 3: Implement** the three helpers; make `hasInviteMetadataChanges` and `resolveEmployeeUpdatePlan` compare a null email as `""`. In `employee-form.tsx` and `employees-manager.tsx` change only what the nullable email needs to compile (`employee?.email ?? ""`); Task 6 reworks both.

- [ ] **Step 4: Update presentation**

  - `EmployeeIdentity` and the mobile card show `employeeSubtitle(employee)` under the name (nothing when empty); the mobile card appends the role only when `hasAppAccess`.
  - The role column and badge render "—" (muted text, no badge) when `!hasAppAccess(employee)`.
  - The status column keeps its accessor; only its labels change through the messages above.
  - The delete dialog passes `{ name: displayName(deleteTarget) }`.

- [ ] **Step 5: Run to verify it passes**

Run: `pnpm --filter @haccp/web exec vitest run src/features/employees && pnpm --filter @haccp/web typecheck`
Expected: PASS, clean.

- [ ] **Step 6: Commit**

```bash
git add apps/web
git commit -m "feat(web): show app access and position in the employees list"
```

---

### Task 6: Web — add and edit staff, give access

**Files:**
- Modify: `apps/web/src/features/employees/employee-form.tsx`, `employees-manager.tsx`, `utils.ts`, `data-table/row-actions.ts`, `hooks/use-employees-mutations.ts`, `apps/web/src/lib/api/error-presentation.ts`, `apps/web/messages/en.json`, `apps/web/messages/bg.json`
- Test: `apps/web/src/features/employees/utils.test.ts`

**Interfaces:**
- Consumes: `inviteEmployeeSchema` / `InviteEmployeeInput`, Task 5 helpers.
- Produces:
  - `EmployeeFormValues = { firstName: string; lastName: string; position: string; locationIds: string[]; giveAccess: boolean; email: string; role: OrgRole }`
  - `EmployeeForm` props: `onSave: (values: EmployeeFormValues) => Promise<boolean>` (the `inviteNow` argument goes away) and `initialGiveAccess?: boolean`.
  - `useEmployeesMutations().invite` takes `{ id: string; input?: InviteEmployeeInput }`.
  - In `utils.ts`:

    ```ts
    export type EmployeeSavePlan = {
      profile: UpdateEmployeeProfileInput | null; // PATCH /profile
      role: OrgRole | null;                      // PATCH /role (active only)
      invite: InviteEmployeeInput | null;        // POST /invite
    };
    export function resolveEmployeeSavePlan(employee: EmployeeResponse, values: EmployeeFormValues): EmployeeSavePlan;
    ```

    It replaces `resolveEmployeeUpdatePlan`. Location changes stay where the manager computes them today.

**Form behaviour**

- Field order: first name, last name, position (optional), locations (when the picker shows today), then a `Switch` "App access" with a one-line description. Email and role render only while the switch is on, or always for an invited or active employee (who has no switch).
- Add: switch off by default. One primary button — "Save" when off, "Save and invite" when on. The outline "Save" beside "Save and invite" is removed.
- Edit a draft: the switch starts at `initialGiveAccess ?? false`; an existing email is prefilled. Edit invited/active: as today, plus position (editable for active).
- Validation: email required and valid, role required, **only while the switch is on**; with it off the role submitted is `ORG_ROLE.EMPLOYEE` and the location rule uses that role.
- Row action "invite" becomes "Give app access" (`giveAccess`): for a draft with an email it invites in one click as today; for a draft without one it opens the edit form with `initialGiveAccess`.

**Copy** (`EmployeesPage`, plus one error code):

| Key | en | bg |
|---|---|---|
| `positionLabel` | Position | Длъжност |
| `positionPlaceholder` | e.g. Butcher | напр. Месар |
| `accessLabel` | App access | Достъп до приложението |
| `accessDescription` | Invite this person to sign in and fill in checks. | Поканете този човек да влиза и да попълва проверки. |
| `giveAccess` | Give app access | Дай достъп до приложението |
| `addDescription` | Add someone to your staff list. They only need an email if they will use the app. | Добавете човек към персонала. Имейл е нужен само ако ще използва приложението. |
| `validation.emailRequired` | Enter an email to give app access. | Въведете имейл, за да дадете достъп. |
| `ApiErrors.codes.employeeEmailRequired` (same namespace as `employeeEmailExists`) | This person needs an email before they can be invited. | Нужен е имейл, преди човекът да бъде поканен. |

`sendInvitation` is replaced by `giveAccess`; remove the old key from both files.

- [ ] **Step 1: Write the failing tests** for `resolveEmployeeSavePlan` in `utils.test.ts` (replacing the `resolveEmployeeUpdatePlan` cases):

```ts
const values = (over = {}) => ({ firstName: "Иван", lastName: "Петров", position: "Месар", locationIds: [], giveAccess: false, email: "", role: ORG_ROLE.EMPLOYEE, ...over });

it("plans nothing when nothing changed", () => {
  const e = employee({ status: "draft", email: null, firstName: "Иван", lastName: "Петров", position: "Месар" });
  expect(resolveEmployeeSavePlan(e, values())).toEqual({ profile: null, role: null, invite: null });
});
it("sends only the position for an active employee", () => {
  const e = employee({ status: "active", position: null });
  expect(resolveEmployeeSavePlan(e, values({ firstName: e.firstName, lastName: e.lastName, email: e.email ?? "", role: e.role }))).toEqual({ profile: { position: "Месар" }, role: null, invite: null });
});
it("sends a role change for an active employee through the role endpoint", () => {
  const e = employee({ status: "active", role: ORG_ROLE.EMPLOYEE, position: "Месар" });
  expect(resolveEmployeeSavePlan(e, values({ firstName: e.firstName, lastName: e.lastName, email: e.email ?? "", role: ORG_ROLE.ADMIN })).role).toBe(ORG_ROLE.ADMIN);
});
it("gives a draft access with the email and role in the invite, not the profile", () => {
  const e = employee({ status: "draft", email: null, firstName: "Иван", lastName: "Петров", position: "Месар" });
  expect(resolveEmployeeSavePlan(e, values({ giveAccess: true, email: "i@shop.bg", role: ORG_ROLE.ADMIN }))).toEqual({ profile: null, role: null, invite: { email: "i@shop.bg", role: ORG_ROLE.ADMIN } });
});
it("clears a position with null", () => {
  const e = employee({ status: "draft", email: null, firstName: "Иван", lastName: "Петров", position: "Месар" });
  expect(resolveEmployeeSavePlan(e, values({ position: "  " })).profile).toEqual({ position: null });
});
it("keeps email and role in the profile for an invited employee", () => {
  const e = employee({ status: "invited", email: "old@shop.bg", firstName: "Иван", lastName: "Петров", position: "Месар" });
  expect(resolveEmployeeSavePlan(e, values({ giveAccess: true, email: "new@shop.bg" })).profile).toMatchObject({ email: "new@shop.bg" });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @haccp/web exec vitest run src/features/employees/utils.test.ts`
Expected: FAIL — `resolveEmployeeSavePlan` is not exported.

- [ ] **Step 3: Implement `resolveEmployeeSavePlan`** — `profile` carries only fields that changed; a draft with the switch off never sends `email` or `role`.

- [ ] **Step 4: Rework `EmployeeForm`** to the behaviour above, with the existing `Switch` from `@/components/ui/switch`. Keep the resend-confirmation dialog for invited employees keyed on `hasInviteMetadataChanges`; a position-only change must not trigger it.

- [ ] **Step 5: Rework `handleSave` in `employees-manager.tsx`**

  - Create: one `create.mutateAsync` — `{ firstName, lastName, position, locationIds }` plus `{ email, role, inviteNow: true }` when `giveAccess`.
  - Edit: run the plan in order `profile` → `role` → locations → `invite`. Toast `toast.createInviteSuccess` / `toast.inviteSuccess` when an invitation went out, else the existing ones.
  - `handleInvite(employee)`: `employee.email` present → `invite.mutateAsync({ id })`; else open the form with `initialGiveAccess`.

- [ ] **Step 6: Map the error code** in `error-presentation.ts` beside `EMPLOYEE_EMAIL_EXISTS`, add all copy to both message files, and check parity:

Run: `node -e 'const k=o=>Object.entries(o).flatMap(([a,v])=>typeof v==="object"?k(v).map(b=>a+"."+b):[a]);const e=k(require("./apps/web/messages/en.json")),b=k(require("./apps/web/messages/bg.json"));console.log(e.length,b.length,e.filter(x=>!b.includes(x)),b.filter(x=>!e.includes(x)))'`
Expected: two equal counts and two empty arrays.

- [ ] **Step 7: Run tests and typecheck**

Run: `pnpm --filter @haccp/web exec vitest run src/features/employees && pnpm --filter @haccp/web typecheck && pnpm --filter @haccp/web lint`
Expected: PASS, clean.

- [ ] **Step 8: Verify in the browser** (dev server via the preview tool, signed in as an admin; needs real Clerk dev keys — if they are missing, say so in the PR instead of skipping silently):

  1. Add "Иван Петров", position "Месар", switch off → row shows App access "None", role "—", subtitle "Месар".
  2. Row menu → "Give app access" → form opens with the switch on; save with no email → inline "Enter an email to give app access."
  3. Enter an email, save → row shows "Invited".
  4. Edit an active employee → email and names disabled, position editable and saved.
  5. At 375px width the mobile card shows name, subtitle and the access badge without overflow.

- [ ] **Step 9: Commit**

```bash
git add apps/web
git commit -m "feat(web): add staff without an email and give access later"
```

---

### Task 7: Whole-branch verification and PR

- [ ] **Step 1: Run everything**

Run: `pnpm lint && pnpm typecheck && pnpm turbo test && pnpm --filter @haccp/api test:integration && pnpm build`
Expected: all green. Then `pnpm test:discovery` — no stray test files.

- [ ] **Step 2: Check migration drift**

Run: `pnpm --filter @haccp/api db:check`
Expected: nothing generated.

- [ ] **Step 3: Check the demo seed still runs** against the local database (it creates staff with emails; nullable email must not break its lookups).

Run: `pnpm --filter @haccp/api db:seed --org <local org id> --days 3`
Expected: completes without error.

- [ ] **Step 4: Open the PR** against `main` once the user gives the Linear issue id and agrees to push (push and PR as `SimonBane`). Title: `feat(employees): staff without app access`. Body: summary, test plan, the `HACCP-*` issue, "PR 1 of 3" with a link to the spec, and a note that the migration is additive (no hosted reset).
