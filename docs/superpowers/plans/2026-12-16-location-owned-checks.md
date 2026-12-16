# Location-Owned Checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A check belongs to one location, so editing or deleting it never touches another location, and every `form*` / `task*` name that means "check" is renamed, on one regenerated baseline migration.

**Architecture:** Ownership first, rename second, in one branch. Tasks 1–6 move the API surface under the location, delete the unused write routes, give forms a `location_id` with composite keys that pin a whole check to its location, drop the now-redundant `organization_id`, and teach the web that checks are per location. Tasks 7–11 are behaviour-free renames, one layer at a time (database, API modules, shared package + API contract, web, messages), each leaving the whole repo green. Task 12 sweeps for leftovers, updates docs, recreates the local database and verifies end to end.

**Tech Stack:** Hono + `@hono/zod-openapi`, Drizzle + Postgres 16, Redis, Zod v4, Next.js 16 / React 19, TanStack Query, next-intl v4, Vitest (unit + integration harness), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-location-owned-checks-design.md`. Read it first; this plan argues from it.

## Global Constraints

- Work on branch `refactor/location-owned-checks`, cut from an up-to-date `main`, in its own worktree. The main checkout currently holds unrelated uncommitted work on `fix/targets-page-width` (it edits `CLAUDE.md` and both message files): do not touch it, and expect to rebase over it before Tasks 6, 11 and 12 if it has merged. Carry the spec and this plan onto the branch and commit them first: `docs(checks): design and plan for location-owned checks`.
- Commits are Conventional Commits, authored by the user only: no `Co-Authored-By` trailer, no Claude attribution anywhere. Run the commit steps only once the user has agreed to commits for this execution. Ownership work (Tasks 1–6) and rename work (Tasks 7–11) never share a commit.
- No existing data is kept. Never write or edit a migration or snapshot by hand, never run `drizzle-kit push`, never use `generate --custom`.
- **Baseline regeneration** (Tasks 4, 5, 7), exactly: delete every `apps/api/drizzle/*.sql` and every `apps/api/drizzle/meta/*_snapshot.json`; set `apps/api/drizzle/meta/_journal.json` to `{"version":"7","dialect":"postgresql","entries":[]}`; run `pnpm --filter @haccp/api db:generate --name=baseline`; run `pnpm --filter @haccp/api db:check` and confirm it prints "No schema changes, nothing to migrate" and leaves `git status` showing only `0000_baseline.sql`, `meta/0000_snapshot.json` and `meta/_journal.json`. The local dev database is stale from Task 4 until Task 12 recreates it; the integration database is rebuilt by its global setup on every run.
- "Form" survives with one meaning, the questions: `FormDefinition`, `FormField`, `formDefinitionSchema`, `formFieldSchema` and the field schemas, `FIELD_TYPE`, `FORM_MAX_FIELDS`, `FORM_FIELD_LABEL_MAX_LENGTH`, `FORM_FIELD_HELP_MAX_LENGTH`, `formElementIdSchema`, `lib/form-answers.ts`, `FORM_FIELD_PARAMETER_CHANGED`, and web components that render or edit fields and answers. Unrelated uses of the word (an HTML form such as `targets-form.tsx`, `TargetsPage.form`) are not touched.
- A check from another location answers **404**, the same as one that does not exist.
- API: routes → service → repository → mapper, routes never touch the db; read request state through `src/lib/context.ts`; throw `AppError` subclasses; no N+1 (batch with `inArray`, join in memory through a `Map`); multi-statement writes in a transaction; imports carry `.js`.
- `@haccp/shared` is consumed from `dist/`: after editing it, run `pnpm --filter @haccp/shared build` before running `vitest` or `tsc` directly in an app. New or renamed shared exports need a manual entry in `packages/shared/src/index.ts`.
- Web: compose `@/components/ui/*` only; types and schemas from `@haccp/shared`; no barrel files; every query key in `src/lib/api/query-keys.ts`; dialogs stay mounted with `open` toggled. Every user-facing string exists in both `apps/web/messages/en.json` and `bg.json` at key parity.
- Comments: one short line, only for a non-obvious why. When touching a file, delete or rewrite comments that describe org-wide forms.
- Never run repo-wide `pnpm format`; format the files you touched (`pnpm exec prettier --write <files>`).
- Consult Context7 before using a Drizzle, Hono/zod-openapi, TanStack Query, next-intl or Base UI API you have not already seen in the file you are editing.
- Commands: one API unit file `pnpm --filter @haccp/api exec vitest run <path>`; integration `pnpm docker:up` then `pnpm --filter @haccp/api test:integration` (one file: append the path); web `pnpm --filter @haccp/web exec vitest run <path>`; everything `pnpm turbo lint typecheck test` then `pnpm test:discovery`.

## Review Focus

1. **An admin switches location with unsaved edits and cancels the prompt** — they stay on the check, the switcher goes back to the check's location, and a later save goes to that location. (Task 6)
2. **Two admins at one location create a check with the same name at the same moment** — one gets 201, the other 409 with the name-exists code, never a 500. (Task 4)
3. **A check is deleted and one with the same name is created again at that location** — accepted; the archived one does not hold the name. (Task 4)
4. **A location whose only checks are deleted (archived) ones is deleted** — refused with 409 `LOCATION_HAS_DEPENDENCIES`, not a 500 from the foreign key. (Task 4)
5. **The cron materialize run for an organization with two locations, after `organization_id` is gone** — upcoming occurrences are created at both locations. (Task 5)

---

## File map

| Area | Files | Change |
| --- | --- | --- |
| Shared | `packages/shared/src/schemas/check.ts`, `form.ts`, `task-template.ts`, `task-occurrence.ts`, `task-record.ts`, `today.ts`, `records.ts`, `error.ts`, `lib/form-library.ts`, `index.ts` | List schema (T1); dead request schemas removed (T3); renamed and split (T9) |
| DB schema | `apps/api/src/core/db/schema/{forms,form-versions,task-templates,task-template-targets,task-occurrences,task-records,task-record-readings,task-record-deviations}.ts`, `index.ts`, `schema.test.ts` | Location keys (T4); no `organization_id` (T5); renamed (T7) |
| Migrations | `apps/api/drizzle/0000_baseline.sql`, `meta/*`, `README.md` | Regenerated (T4, T5, T7); history entry (T12) |
| API checks | `apps/api/src/modules/checks/check.{routes,service}.ts` | List, get, delete (T1); owns all check writes (T3); location-scoped (T4) |
| API forms | `apps/api/src/modules/forms/*` | Routes and service deleted (T3); repository by location (T4); folded into `checks` (T8) |
| API schedules | `apps/api/src/modules/task-templates/*` | Routes and service deleted (T3); renamed `check-schedules` (T8) |
| API other | `modules/{task-occurrences,task-records,today,records,locations}/*`, `routes/index.ts`, `scripts/seed/*`, `scripts/restore/*`, `vercel.json` | Follow ownership (T4, T5) and renames (T7–T9) |
| Integration | `apps/api/tests/integration/harness/{fixtures.ts,checks.ts}`, the seven specs that call removed routes, new `check-ownership.integration.test.ts` | Setup re-pointed (T3); ownership cases (T4, T5); renamed (T8, T9) |
| Web data | `apps/web/src/lib/api/{server.ts,query-keys.ts}`, `lib/api-client.ts`, `features/checks/hooks/*` | One list per location (T2); renamed (T9, T10) |
| Web checks | `features/checks/**`, `features/forms/**`, `features/task-templates/**`, `app/[locale]/(dashboard)/dashboard/(admin)/{checks,forms,task-templates}/**` | Per-location list (T2); editor switch (T6); folders folded, redirects deleted (T10) |
| Messages | `apps/web/messages/{en,bg}.json` | Copy (T2, T6); groups moved (T11) |
| e2e | `e2e/support/{forms,tasks,records,today,api}.ts`, `e2e/tests/**` | Setup re-pointed (T3); renamed (T9, T10) |
| Docs | `CLAUDE.md`, `apps/api/drizzle/README.md`, `e2e/README.md` | T12 |

---

### Task 1: API reads and deletes a check under its location

Semantics do not change yet: forms are still org-wide in the database. This task only gives the web one place to read from.

**Files:**
- Modify: `packages/shared/src/schemas/check.ts`, `packages/shared/src/index.ts`
- Modify: `apps/api/src/modules/checks/check.routes.ts`, `apps/api/src/modules/checks/check.service.ts`
- Test: `apps/api/tests/integration/checks.integration.test.ts`

**Interfaces:**
- Produces (shared): `checkListResponseSchema = z.object({ items: z.array(checkResponseSchema) })`, `type CheckListResponse`.
- Produces (service): `checkService.list(db: Db, scope: CheckScope): Promise<CheckListResponse>`; `checkService.get(db: Db, scope: CheckScope, formId: string): Promise<CheckResponse>` (throws `NotFoundError("Check not found")`); `checkService.delete(db: Db, scope: CheckScope, formId: string): Promise<void>`.
- Produces (HTTP, all admin-only, under `/locations/:locationId/checks`): `GET /` → 200 `CheckListResponse`; `GET /{formId}` → 200 `CheckResponse` or 404; `DELETE /{formId}` → 204 or 404.

- [ ] **Step 1: Write the failing integration tests** in `checks.integration.test.ts`, using `seedOrganization` and `asAdmin`:

```ts
it("lists each check with its schedules at this location", async () => {
  const res = await asAdmin(org).get(`/locations/${org.locations.main.id}/checks`);
  expect(res.status).toBe(200);
  const body = checkListResponseSchema.parse(await res.json());
  const fridge = body.items.find((item) => item.form.id === org.forms.fridgeCheck.id);
  expect(fridge?.schedules.map((s) => s.id)).toEqual([org.templates.temperature.id]);
  expect(fridge?.schedules[0]?.targets.length).toBeGreaterThan(0);
});

it("returns one check, and 404 for an unknown id", async () => {
  const found = await asAdmin(org).get(`/locations/${org.locations.main.id}/checks/${org.forms.fridgeCheck.id}`);
  expect(checkResponseSchema.parse(await found.json()).form.id).toBe(org.forms.fridgeCheck.id);
  const missing = await asAdmin(org).get(`/locations/${org.locations.main.id}/checks/${randomUUID()}`);
  expect(missing.status).toBe(404);
});

it("deletes a check: it leaves the list and its schedules stop", async () => {
  const res = await asAdmin(org).delete(`/locations/${org.locations.main.id}/checks/${org.forms.cleaning.id}`);
  expect(res.status).toBe(204);
  const list = checkListResponseSchema.parse(
    await (await asAdmin(org).get(`/locations/${org.locations.main.id}/checks`)).json(),
  );
  expect(list.items.some((item) => item.form.id === org.forms.cleaning.id)).toBe(false);
});

it("refuses an employee", async () => {
  const res = await asEmployee(org).get(`/locations/${org.locations.main.id}/checks`);
  expect(res.status).toBe(403);
});
```

Adapt the request helpers to the harness's real call shape (read `harness/request.ts`), and assert the schedule the fixture gives that form at `main`; the assertions are otherwise fixed. Items come back in the order the forms list returns today.

- [ ] **Step 2: Run** `pnpm --filter @haccp/api test:integration tests/integration/checks.integration.test.ts` — expect the four new cases to fail with 404.

- [ ] **Step 3: Add `checkListResponseSchema` / `CheckListResponse`** to `check.ts` and the barrel; `pnpm --filter @haccp/shared build`.

- [ ] **Step 4: Implement `list`, `get`, `delete` on `checkService`** and the three routes in `check.routes.ts`. `list` runs three queries, not one per check: active forms of the organization with their latest versions (`formRepository.findManyActiveWithLatestVersion`), this location's active schedules (`taskTemplateRepository.findManyActiveWithFormByLocation`), and their targets (`findTargetsByTemplateIds`); group schedules by `formId` in a `Map`. `get` reuses the existing `loadCheck` and maps its missing form to `NotFoundError`. `delete` calls `formService.delete` for now.

- [ ] **Step 5: Run** the file again — expect PASS; then `pnpm turbo lint typecheck --filter=@haccp/api --filter=@haccp/shared`.

- [ ] **Step 6: Commit** `feat(checks): list, read and delete checks under the location`.

---

### Task 2: Web reads checks from the one list

**Files:**
- Modify: `apps/web/src/lib/api/server.ts`, `apps/web/src/lib/api-client.ts`, `apps/web/src/lib/api/query-keys.ts`
- Create: `apps/web/src/features/checks/hooks/use-checks-query.ts`, `apps/web/src/features/checks/hooks/use-check-delete.ts`
- Delete: `apps/web/src/features/forms/hooks/use-forms-query.ts`, `apps/web/src/features/forms/hooks/use-forms-mutations.ts`, `apps/web/src/features/task-templates/hooks/use-task-templates-query.ts`
- Modify: `apps/web/src/features/checks/lib/check-rows.ts` (+ `.test.ts`), `checks-manager.tsx`, `data-table/mobile-card.tsx`, `components/when-summary.tsx`, `hooks/use-check-save.ts`, `apps/web/src/features/forms/components/builder/form-builder.tsx`, `apps/web/src/features/targets/hooks/use-targets-mutations.ts`
- Modify: `apps/web/src/app/[locale]/(dashboard)/dashboard/(admin)/checks/page.tsx`, `checks/[formId]/page.tsx`, `checks/new/page.tsx`
- Modify: `apps/web/messages/en.json`, `bg.json` (remove `ChecksPage.mode.elsewhereOnly`)

**Interfaces:**
- Consumes: Task 1's three routes, `checkListResponseSchema`, `checkResponseSchema`.
- Produces: `queryKeys.checks(locationId) → ["checks", locationId]`, `queryKeys.allChecks() → ["checks"]`; `"checks"` joins `isLocationScopedQueryKey`; `queryKeys.forms`, `taskTemplates`, `allTaskTemplates` are gone.
- Produces: `listChecks(locationId): Promise<CheckListResponse>`, `getCheck(locationId, formId): Promise<CheckResponse | null>` (null on 404 or 400) in `server.ts`; `listForms`, `getForm`, `listTaskTemplates` are gone.
- Produces: `useChecksQuery({ initialData?, initialLocationId? })` (data: `CheckResponse[]`, keyed by the active location); `useCheckDelete()` (DELETE `/locations/:id/checks/:formId`, invalidates `checks(locationId)` and `todayByLocation(locationId)`).
- Produces: `toCheckRows(checks: readonly CheckResponse[]): CheckRow[]` with `CheckRow = { form: FormResponse; schedules: TaskTemplateResponse[]; mode: CheckMode }` — no `elsewhereCount`.

- [ ] **Step 1: Rewrite `check-rows.test.ts`** for the new signature:

```ts
it("maps a check to its row and mode", () => {
  expect(toCheckRows([check({ onDemand: true })])[0]?.mode).toBe("on_demand");
  expect(toCheckRows([check({ schedules: [schedule()] })])[0]?.mode).toBe("scheduled");
  expect(toCheckRows([check({ schedules: [] })])[0]?.mode).toBe("unscheduled");
});
it("has no notion of other locations", () => {
  expect(toCheckRows([check({ schedules: [] })])[0]).not.toHaveProperty("elsewhereCount");
});
```

Delete the "counts the schedules at other locations" case. Add to the query-keys test (create `query-keys.test.ts` next to it if none exists): `isLocationScopedQueryKey(queryKeys.checks("a"))` is `true`.

- [ ] **Step 2: Run** `pnpm --filter @haccp/web exec vitest run src/features/checks/lib/check-rows.test.ts` — expect FAIL.

- [ ] **Step 3: Implement.** Replace the three server fetchers and the three hooks as in Interfaces. The checks page fetches `listChecks(locationId)` once; the edit page fetches `getCheck(locationId, formId)` and `listTargets(locationId)`, and takes its schedules from the check. The builder's `schedulesQuery` becomes the check's own `schedules`; its name-taken hint reads names from `useChecksQuery`. The delete dialog's schedule count is `row.schedules.length`. Every `invalidateQueries` on the removed keys moves to `queryKeys.checks(locationId)` (or `allChecks()` where it was `allTaskTemplates()`). Remove the `elsewhereOnly` label and its message key from both locales.

- [ ] **Step 4: Run** `pnpm --filter @haccp/web test` and `pnpm turbo lint typecheck --filter=@haccp/web` — expect PASS.

- [ ] **Step 5: Commit** `refactor(web): read checks from the per-location list`.

---

### Task 3: Remove the unused form and schedule routes

After this the check save is the only way to create or change a check, its version or its schedules.

**Files:**
- Delete: `apps/api/src/modules/forms/form.routes.ts`, `form.service.ts`, `form.service.test.ts`; `apps/api/src/modules/task-templates/task-template.routes.ts`, `task-template.service.ts`, `task-template.service.test.ts`
- Create: `apps/api/src/modules/checks/check.service.test.ts`, `apps/api/tests/integration/harness/checks.ts`
- Modify: `apps/api/src/modules/checks/check.service.ts`, `apps/api/src/routes/index.ts`, `apps/api/src/modules/forms/form.repository.ts`, `apps/api/src/modules/task-templates/task-template.repository.ts`
- Modify: `packages/shared/src/schemas/form.ts`, `task-template.ts`, `index.ts`
- Modify (setup only): `apps/api/tests/integration/{checks,forms-and-targets,on-demand-records,task-occurrence-materialization,task-template-archive,task-template-ownership,today-occurrences,route-mount-order}.integration.test.ts`
- Modify: `e2e/support/forms.ts`, `e2e/support/tasks.ts`

**Interfaces:**
- Consumes: Task 1's `checkService.list/get/delete`.
- Produces: `checkService.delete` holds the archive logic itself (moved from `formService.delete`); `TARGETS_ISSUE_MESSAGES` is exported from `check.service.ts`.
- Produces (harness, `harness/checks.ts`): `createCheck(actor, locationId, input: Partial<CreateCheckInput>): Promise<CheckResponse>` (defaults: `name` unique per call, `category: "temperature"`, `appliesTo: "per_item"`, `onDemand: false`, `definition: FRIDGE_CHECK_DEFINITION`, `schedules: []`); `saveCheck(actor, locationId, formId, change: Partial<Omit<UpdateCheckInput, "base">>): Promise<Response>` (GETs the check, builds `base` with `checkBaseOf`, sends everything it read with `change` laid over it).
- Removed (HTTP): `GET/POST /forms`, `GET/PATCH/DELETE /forms/{formId}`, `POST /forms/{formId}/versions`, every route under `/locations/:locationId/task-templates`.
- Removed (shared, with their barrel lines): `updateFormSchema`, `UpdateFormInput`, `createFormVersionSchema`, `CreateFormVersionInput`, `CreateFormInput`, `formListItemSchema`, `FormListItem`, `formListResponseSchema`, `FormListResponse`, `createTaskTemplateSchema`, `CreateTaskTemplateInput`, `updateTaskTemplateSchema`, `UpdateTaskTemplateInput`, `taskTemplateListResponseSchema`, `TaskTemplateListResponse`, and `TaskTemplateFieldsInput` if nothing else imports it.

- [ ] **Step 1: Add `harness/checks.ts`** and re-point the specs' setup. The rule for every spec: assertions stay, only how the data got there changes.

| Old setup call | New setup call |
| --- | --- |
| `POST /forms` | `createCheck(actor, locationId, { ... })` |
| `PATCH /forms/{id}` | `saveCheck(actor, locationId, id, { name, category, appliesTo, onDemand })` |
| `POST /forms/{id}/versions` | `saveCheck(actor, locationId, id, { definition })` |
| `DELETE /forms/{id}` | `DELETE /locations/{locationId}/checks/{id}` |
| `POST /locations/{l}/task-templates` | `saveCheck(actor, l, formId, { schedules: [...existing, schedule] })` |
| `PATCH /locations/{l}/task-templates/{t}` | `saveCheck(actor, l, formId, { schedules: [{ id: t, ...changed }] })` |
| `DELETE /locations/{l}/task-templates/{t}` | `saveCheck(actor, l, formId, { schedules: existing.filter(not t) })` |
| `GET /forms`, `GET .../task-templates` | `GET /locations/{l}/checks` |

A case that tested a removed route's own contract (its validation, its admin guard, its 404) is re-pointed at the check route when the same rule exists there, and deleted otherwise; list every deleted case by name in the commit body. Port each case of `form.service.test.ts` and `task-template.service.test.ts` whose behaviour is still reachable through `checkService` into `check.service.test.ts`, mocking the repositories the same way; delete the rest.

- [ ] **Step 2: Run** `pnpm --filter @haccp/api test:integration` — expect PASS with the old routes still mounted. This proves the re-pointed setup is equivalent before anything is removed.

- [ ] **Step 3: Add the failing removal test** to `route-mount-order.integration.test.ts`:

```ts
it.each([
  ["get", "/forms"],
  ["post", "/forms"],
  ["get", `/locations/${org.locations.main.id}/task-templates`],
  ["post", `/locations/${org.locations.main.id}/task-templates`],
])("%s %s is gone", async (method, path) => {
  const res = await asAdmin(org)[method](path);
  expect(res.status).toBe(404);
});
```

Run it — expect FAIL (200/400).

- [ ] **Step 4: Remove.** Move `formService.delete`'s body into `checkService.delete`; move `TARGETS_ISSUE_MESSAGES` into `check.service.ts`; delete the six module files; drop the `/forms` and `/locations/:locationId/task-templates` mounts and imports from `routes/index.ts`; delete repository methods and shared exports left without a caller (`pnpm knip` lists them); re-point `e2e/support/forms.ts` and `tasks.ts` at the check routes with the same table.

- [ ] **Step 5: Run** `pnpm --filter @haccp/shared build && pnpm turbo lint typecheck test && pnpm --filter @haccp/api test:integration && pnpm knip` — expect PASS, and knip reporting nothing new.

- [ ] **Step 6: Commit** `refactor(api): make the check save the only way to write a check`.

---

### Task 4: A check belongs to one location

**Files:**
- Modify: `apps/api/src/core/db/schema/forms.ts`, `form-versions.ts`, `task-templates.ts`, `task-occurrences.ts`, `task-records.ts`, `schema.test.ts`
- Regenerate: `apps/api/drizzle/0000_baseline.sql`, `meta/*`
- Modify: `apps/api/src/modules/forms/form.repository.ts`, `form.rules.ts`, `form.mapper.ts`; `modules/checks/check.service.ts`; `modules/task-templates/task-template.repository.ts`; `modules/today/today.service.ts`, `today.repository.ts`; `modules/task-records/task-record.service.ts`, `task-record.repository.ts`; `modules/task-occurrences/task-occurrence.service.ts`, `task-occurrence.repository.ts`; `modules/records/records.repository.ts`; `modules/locations/location.service.ts`
- Modify: `apps/api/src/scripts/seed/seed.ts`, `scripts/restore/restore.ts`
- Modify: `apps/api/tests/integration/harness/fixtures.ts`, `db-constraints.integration.test.ts`, `locations.integration.test.ts`
- Create: `apps/api/tests/integration/check-ownership.integration.test.ts`
- Modify: `packages/shared/src/schemas/form.ts` (the `onDemand` comment only)

**Interfaces:**
- Produces (columns): `forms.location_id uuid NOT NULL`, `form_versions.location_id uuid NOT NULL`.
- Produces (keys, exact names):
  - `forms_location_organization_fk` `(location_id, organization_id)` → `locations(id, organization_id)` ON DELETE RESTRICT
  - `forms_id_location_id_unique` UNIQUE `(id, location_id)`
  - `forms_location_id_name_active_unique` UNIQUE INDEX `(location_id, lower(name)) WHERE archived_at IS NULL` — replaces `forms_organization_id_name_active_unique`
  - `form_versions_form_location_fk` `(form_id, location_id)` → `forms(id, location_id)` RESTRICT — replaces `form_versions_form_organization_fk`
  - `form_versions_id_location_id_unique` UNIQUE `(id, location_id)` — replaces `form_versions_id_organization_id_unique`
  - `task_templates_form_location_fk` `(form_id, location_id)` → `forms(id, location_id)` RESTRICT — replaces `task_templates_form_organization_fk`
  - `task_occurrences_form_version_location_fk` and `task_records_form_version_location_fk` `(form_version_id, location_id)` → `form_versions(id, location_id)` RESTRICT — replace the two `*_form_version_organization_fk`
  - `forms_id_organization_id_unique` is dropped.
- Produces (repository): every `formRepository` method that took `organizationId` takes `locationId` instead and filters on `forms.locationId`: `findManyActiveWithLatestVersion(db, locationId)`, `findManyActiveOnDemandWithLatestVersion(db, locationId)`, `findActiveWithLatestVersion(db, locationId, formId, opts?)`, `updateActive(db, locationId, formId, data)`, `archiveActive(db, locationId, formId)`. `publishIfChanged(tx, current, definition)` reads organization and location off `current.form`.
- Produces (fixture): `SeededOrg.forms.fridgeCheck` and `.cleaning` belong to `locations.main`; add `SeededOrg.annexForms: { cleaning: { id: string; versionId: string } }`, a separate check named like main's, owned by `locations.annex`, with its own version and one schedule.
- `organization_id` stays on all five tables in this task; Task 5 removes it.

- [ ] **Step 1: Write the failing tests.** In `check-ownership.integration.test.ts` (use `createCheck` / `saveCheck` from `harness/checks.ts`; `main` and `annex` are the org's two locations):

```ts
it("a check created at one location does not exist at another", async () => {
  const check = await createCheck(admin, main.id, { name: "Fridge log" });
  const annexList = await listChecks(admin, annex.id);
  expect(annexList.items.some((item) => item.form.id === check.form.id)).toBe(false);
  expect((await admin.get(`/locations/${annex.id}/checks/${check.form.id}`)).status).toBe(404);
  expect((await saveCheck(admin, annex.id, check.form.id, { name: "Hijacked" })).status).toBe(404);
  expect((await admin.delete(`/locations/${annex.id}/checks/${check.form.id}`)).status).toBe(404);
});

it("the same name is accepted at two locations and refused twice at one", async () => {
  await createCheck(admin, main.id, { name: "Opening checks" });
  await expect(createCheck(admin, annex.id, { name: "Opening checks" })).resolves.toBeDefined();
  const again = await postCheck(admin, main.id, { name: "opening CHECKS" });
  expect(again.status).toBe(409);
  expect(JSON.stringify(await again.json())).toContain("FORM_NAME_EXISTS");
});

it("two simultaneous creates of one name give one 201 and one 409", async () => {
  const [a, b] = await Promise.all([
    postCheck(admin, main.id, { name: "Race" }),
    postCheck(admin, main.id, { name: "Race" }),
  ]);
  expect([a.status, b.status].sort()).toEqual([201, 409]);
});

it("a deleted check frees its name at that location", async () => {
  const first = await createCheck(admin, main.id, { name: "Weekly clean" });
  await admin.delete(`/locations/${main.id}/checks/${first.form.id}`);
  await expect(createCheck(admin, main.id, { name: "Weekly clean" })).resolves.toBeDefined();
});

it("a when-needed check is on Today only at its own location", async () => {
  const check = await createCheck(admin, main.id, { name: "Delivery", onDemand: true, appliesTo: "location" });
  expect(onDemandIds(await today(admin, main.id))).toContain(check.form.id);
  expect(onDemandIds(await today(admin, annex.id))).not.toContain(check.form.id);
  const log = await admin.post(`/locations/${annex.id}/today/forms/${check.form.id}/records`, validEntry);
  expect(log.status).toBe(404);
  expect(await countRecords(db, annex.id)).toBe(0);
});

it("editing or deleting at one location leaves the other untouched", async () => {
  const before = await snapshot(db, annex.id); // checks, versions, schedules, upcoming occurrences
  await saveCheck(admin, main.id, org.forms.cleaning.id, { name: "Renamed", definition: CHANGED_DEFINITION });
  await admin.delete(`/locations/${main.id}/checks/${org.forms.fridgeCheck.id}`);
  expect(await snapshot(db, annex.id)).toEqual(before);
});
```

Helpers these cases use. Add to `harness/checks.ts`: `postCheck(actor, locationId, input): Promise<Response>` (the raw response, no throw; `createCheck` is built on it) and `listChecks(actor, locationId): Promise<CheckListResponse>`. Keep the rest local to the spec: `today(actor, locationId)` GETs Today for the organization's current date; `onDemandIds(body)` is the ids of the when-needed forms in that payload (`onDemand.forms`); `countRecords(db, locationId)` counts `task_records` rows; `snapshot(db, locationId)` returns that location's rows from `forms`, `form_versions`, `task_templates` and `task_occurrences` dated today or later, each ordered by id; `validEntry` is a body `onDemandRecordInputSchema` accepts for that check; `CHANGED_DEFINITION` is `CLEANING_DEFINITION` with one extra text field. Adapt request calls to `harness/request.ts`; the status codes are fixed.

In `db-constraints.integration.test.ts` (`validRecordAt` / `validTemplateAt` are minimal valid insert rows for that location, modelled on `fixtures.ts`):

```ts
it("refuses a record that points at another location's check version", async () => {
  await expect(
    db.insert(taskRecords).values({ ...validRecordAt(org.locations.annex.id), formVersionId: org.forms.fridgeCheck.versionId }),
  ).rejects.toMatchObject({ cause: { code: PG_ERROR.FOREIGN_KEY } });
});
it("refuses a schedule that points at another location's check", async () => {
  await expect(
    db.insert(taskTemplates).values({ ...validTemplateAt(org.locations.annex.id), formId: org.forms.fridgeCheck.id }),
  ).rejects.toMatchObject({ cause: { code: PG_ERROR.FOREIGN_KEY } });
});
```

Match the rejection shape the file's existing cases use. In `locations.integration.test.ts` (`createLocation` POSTs `/locations` as the file's other cases do):

```ts
it("refuses to delete a location whose only checks are deleted ones", async () => {
  const extra = await createLocation(admin, "Kiosk");
  const check = await createCheck(admin, extra.id, { name: "Temp" });
  await admin.delete(`/locations/${extra.id}/checks/${check.form.id}`);
  const res = await admin.delete(`/locations/${extra.id}`);
  expect(res.status).toBe(409);
  expect(JSON.stringify(await res.json())).toContain("LOCATION_HAS_DEPENDENCIES");
});
```

In `schema.test.ts`, assert the seven key names listed under Interfaces exist on their tables and the four replaced names do not.

- [ ] **Step 2: Run** the three integration files and `schema.test.ts` — expect FAIL (compile errors for the missing column, then assertion failures).

- [ ] **Step 3: Change the schema** to the keys under Interfaces, then follow **Baseline regeneration** from Global Constraints.

- [ ] **Step 4: Follow the column through the code.** `checkService` passes `scope.locationId` wherever it passed `scope.organizationId` to `formRepository`, and inserts forms and versions with `locationId`. Today finds when-needed checks by location. Logging a when-needed entry looks its check up by `(formId, locationId)` and answers 404 on a miss. `taskTemplateRepository.lockActiveFormOnDemand` and `findActiveFormForLocation` filter by location. `records.repository.ts`'s form lookups filter by location. Rename what "everywhere" no longer describes: `formRepository.archiveActiveTemplatesByForm` is now simply this check's schedules, and `stoppedEverywhere` in `check.service.ts` becomes `stopped`. `location.service.ts`'s message becomes `"Cannot delete location while it has equipment, areas, checks or records"`. The seed creates its checks once per location; `restore.ts` and the fixture follow.

- [ ] **Step 5: Run** `pnpm --filter @haccp/shared build && pnpm turbo lint typecheck test && pnpm --filter @haccp/api test:integration` — expect PASS. Existing specs that leaned on one form serving both locations are fixed by using `annexForms`, never by loosening an assertion.

- [ ] **Step 6: Commit** `feat(checks): make a check belong to one location`. Schema, baseline and `meta/` in the same commit.

---

### Task 5: Drop `organization_id` from the check tables

Behaviour-free. The organization is reached through the location, as `targets` already does.

**Files:**
- Modify: `apps/api/src/core/db/schema/forms.ts`, `form-versions.ts`, `task-templates.ts`, `task-occurrences.ts`, `task-records.ts`, `schema.test.ts`
- Regenerate: `apps/api/drizzle/0000_baseline.sql`, `meta/*`
- Modify: every repository, service, mapper, seed, restore and fixture file that reads or writes `organizationId` on those five tables (`grep -rn "organizationId" apps/api/src/modules/{forms,checks,task-templates,task-occurrences,task-records,today,records} apps/api/src/scripts apps/api/tests/integration/harness`)
- Test: `apps/api/tests/integration/task-occurrence-materialization.integration.test.ts`

**Interfaces:**
- Produces (schema): no `organization_id` on `forms`, `form_versions`, `task_templates`, `task_occurrences`, `task_records`. The four `*_location_organization_fk` keys (on `forms`, `task_templates`, `task_occurrences`, `task_records`) become single-column keys named `<table>_location_fk`, `(location_id)` → `locations(id)` ON DELETE RESTRICT.
- Produces (repository): `taskTemplateRepository.findActiveIdsByOrganization(db, organizationId)` keeps its signature and result and joins `locations` to filter. `CheckScope` keeps `organizationId` only if a caller still needs it; otherwise it becomes `{ locationId, timeZone }`.

- [ ] **Step 1: Write the failing tests.** In `schema.test.ts`:

```ts
it.each(["forms", "form_versions", "task_templates", "task_occurrences", "task_records"])(
  "%s has no organization_id",
  (table) => {
    expect(columnNames(table)).not.toContain("organization_id");
    expect(columnNames(table)).toContain("location_id");
  },
);
```

using the file's existing way of reading a table's columns. In `task-occurrence-materialization.integration.test.ts`:

```ts
it("materializes upcoming occurrences at every location of the organization", async () => {
  await runMaterialize();
  expect(await countUpcomingOccurrences(db, org.locations.main.id)).toBeGreaterThan(0);
  expect(await countUpcomingOccurrences(db, org.locations.annex.id)).toBeGreaterThan(0);
});
```

calling the cron route the way the file's existing cases do.

- [ ] **Step 2: Run** both — expect the schema case to FAIL; the materialize case passes already and must keep passing.

- [ ] **Step 3: Remove the column** from the five tables and their composite keys, follow **Baseline regeneration**, then fix every compile error by filtering on `locationId` (or joining `locations` where a query truly spans an organization) and by no longer filling the column on insert.

- [ ] **Step 4: Run** `pnpm turbo lint typecheck test && pnpm --filter @haccp/api test:integration` — expect PASS, `tenant-isolation.integration.test.ts` included and unchanged.

- [ ] **Step 5: Commit** `refactor(db): reach the organization through the location on check tables`.

---

### Task 6: The web treats a check as its location's

**Files:**
- Modify: `apps/web/src/features/checks/lib/check-plan.ts` (+ `.test.ts`), `apps/web/src/features/checks/lib/paths.ts` (+ `.test.ts`), `apps/web/src/features/checks/hooks/use-check-save.ts`, `apps/web/src/features/forms/components/builder/form-builder.tsx`, `apps/web/src/features/checks/checks-manager.tsx`, `apps/web/src/lib/api/query-keys.ts`
- Modify: `apps/web/messages/en.json`, `bg.json`
- Modify: `e2e/tests/checks/where-and-when.spec.ts` (any step that relied on the held banner)

**Interfaces:**
- Consumes: `useLocation()` / `setLocationId` from `features/tenant/tenant-provider.tsx`; the builder's existing discard dialog (`discardOpen`) and `CHECKS_PATH`.
- Produces (`check-plan.ts`): `locationSwitchOutcome(input: { openedAt: string; active: string; dirty: boolean }): "stay" | "leave" | "confirm"`.
- Produces (`paths.ts`): `checkApiPath(locationId: string, formId: string | null): string` → `/locations/{locationId}/checks` for a new check, `/locations/{locationId}/checks/{formId}` otherwise. `useCheckSave(locationId: string)` takes the location to save to as an argument instead of reading the active one, and builds its URL with `checkApiPath`.
- Removed (`check-plan.ts`): `isHeld`, `PlanState.locationId` if nothing else reads it, and `stopsEverywhere` renamed `stopsSchedules`.
- Removed (messages, both locales): `ChecksPage.plan.held` and any key only the held banner used.
- Exact English copy: `FormsPage.builder.stopSchedules.description` → `{count, plural, one {Its schedule stops} other {Its # schedules stop}} and upcoming checks leave Today. Checks already open today stay.`; `FormsPage.publish.stopsSchedules` → `{count, plural, one {Its schedule stops} other {Its # schedules stop}}, since it is now logged when needed.` Write the Bulgarian to match, dropping the same phrase.

- [ ] **Step 1: Write the failing tests** in `check-plan.test.ts`:

```ts
describe("locationSwitchOutcome", () => {
  it("stays while the active location is the one the check was opened at", () => {
    expect(locationSwitchOutcome({ openedAt: "a", active: "a", dirty: true })).toBe("stay");
  });
  it("leaves at once when nothing is unsaved", () => {
    expect(locationSwitchOutcome({ openedAt: "a", active: "b", dirty: false })).toBe("leave");
  });
  it("asks first when edits would be lost", () => {
    expect(locationSwitchOutcome({ openedAt: "a", active: "b", dirty: true })).toBe("confirm");
  });
});
```

Delete the `isHeld` cases and rename the "stops schedules everywhere" case to `stopsSchedules`. In `paths.test.ts`:

```ts
it("builds the save URL from the location the check was opened at", () => {
  expect(checkApiPath("loc-a", null)).toBe("/locations/loc-a/checks");
  expect(checkApiPath("loc-a", "check-1")).toBe("/locations/loc-a/checks/check-1");
});
```

- [ ] **Step 2: Run** `pnpm --filter @haccp/web exec vitest run src/features/checks/lib/check-plan.test.ts src/features/checks/lib/paths.test.ts` — expect FAIL.

- [ ] **Step 3: Implement.** In the builder, keep the location the page was opened at (`initialLocationId`) as `openedAt` for the life of the component, and send every save to it through `useCheckSave(openedAt)`. In an effect on the active location: `"leave"` → `router.replace(CHECKS_PATH)`; `"confirm"` → open the existing discard dialog. Confirming the discard navigates to `CHECKS_PATH`; choosing to keep editing calls `setLocationId(openedAt)`, which returns the outcome to `"stay"`. This applies to a new check and an existing one alike. Delete the held banner, `discardHeldPlan`, the plan reload on location change and their props. Update the two messages; remove the dead keys; fix the stale "a form is org-wide" comment in `query-keys.ts`.

- [ ] **Step 4: Run** `pnpm --filter @haccp/web test && pnpm turbo lint typecheck --filter=@haccp/web --filter=e2e` — expect PASS, message key parity test included.

- [ ] **Step 5: Commit** `feat(web): leave the check editor when the location changes`.

---

## Rename tasks (7–11)

Each is behaviour-free: no test gains or loses an assertion, only names change. Use `git mv` for files so history follows. Each ends with the whole repo green and its own leftover grep returning nothing.

**Identifier rule, applied case-preservingly** (`PascalCase`, `camelCase`, `kebab-case`, `snake_case`, `SCREAMING_CASE`):

| Old stem | New stem |
| --- | --- |
| `TaskTemplateTarget` | `CheckScheduleTarget` |
| `TaskTemplate` | `CheckSchedule` |
| `TaskOccurrence` | `CheckOccurrence` |
| `TaskRecord` | `CheckRecord` |
| `FormVersion` | `CheckVersion` |
| `formId` / `form_id` | `checkId` / `check_id` |
| `Form` / `forms`, where it names the check row | `Check` / `checks` |

Locals follow: a variable holding a schedule is `schedule`, not `template`; one holding a check row is `check`, not `form`. `form` stays only where it holds a `FormDefinition` or a field.

### Task 7: Rename the database

**Files:**
- Rename in `apps/api/src/core/db/schema/`: `forms.ts` → `checks.ts`, `form-versions.ts` → `check-versions.ts`, `task-templates.ts` → `check-schedules.ts`, `task-template-targets.ts` → `check-schedule-targets.ts`, `task-occurrences.ts` → `check-occurrences.ts`, `task-records.ts` → `check-records.ts`, `task-record-readings.ts` → `check-record-readings.ts`, `task-record-deviations.ts` → `check-record-deviations.ts`; update `index.ts`, `schema.test.ts`
- Regenerate: `apps/api/drizzle/0000_baseline.sql`, `meta/*`
- Modify: every importer of those tables under `apps/api/src` and `apps/api/tests`

**Interfaces:**
- Produces (Drizzle exports → SQL tables): `checks` → `checks`, `checkVersions` → `check_versions`, `checkSchedules` → `check_schedules`, `checkScheduleTargets` → `check_schedule_targets`, `checkOccurrences` → `check_occurrences`, `checkRecords` → `check_records`, `checkRecordReadings` → `check_record_readings`, `checkRecordDeviations` → `check_record_deviations`, `checkRecordDeviationAnswers` → `check_record_deviation_answers`; row types `Check`/`NewCheck`, `CheckVersion`/`NewCheckVersion`, and so on.
- Produces (columns, TS property → SQL): `checkId` → `check_id`, `checkVersionId` → `check_version_id`, `checkScheduleId` → `check_schedule_id`, `checkRecordId` → `check_record_id`.
- Every constraint and index name takes its new table and column names by the identifier rule (`task_templates_form_location_fk` → `check_schedules_check_location_fk`, `forms_location_id_name_active_unique` → `checks_location_id_name_active_unique`, and so on).
- Module, service, repository and shared names are untouched here.

- [ ] **Step 1: Update `schema.test.ts`** to the new table, column and key names — run it, expect FAIL.
- [ ] **Step 2: Rename** files, exports, columns and constraint names; follow **Baseline regeneration**; update every importer.
- [ ] **Step 3: Verify.** `pnpm turbo lint typecheck test --filter=@haccp/api && pnpm --filter @haccp/api test:integration` — PASS. `grep -rnE "task_(template|occurrence|record)|form_(id|version)|\"forms\"|\"form_versions\"" apps/api/src apps/api/drizzle/0000_baseline.sql` — no output. The old Drizzle exports no longer exist, so a clean typecheck proves no importer was missed.
- [ ] **Step 4: Commit** `refactor(db): rename form and task tables to checks`.

### Task 8: Rename the API modules

**Files:**
- Move into `apps/api/src/modules/checks/`: `forms/form.repository.ts` → `check.repository.ts`, `forms/form.mapper.ts` → `check.mapper.ts`, `forms/form.rules.ts` → `check.rules.ts`; delete the empty `forms/`
- Rename directories and files: `modules/task-templates/task-template.*` → `modules/check-schedules/check-schedule.*`; `modules/task-occurrences/task-occurrence.*` → `modules/check-occurrences/check-occurrence.*`; `modules/task-records/task-record.*` → `modules/check-records/check-record.*`
- Rename integration specs: `forms-and-targets` → `checks-and-targets`; `task-occurrence-materialization` → `check-occurrence-materialization`; `task-occurrence-record-constraints` → `check-occurrence-record-constraints`; `task-record-deviations` → `check-record-deviations`; `task-record-writes` → `check-record-writes`; `task-template-archive` → `check-schedule-archive`; `task-template-ownership` → `check-schedule-ownership`
- Modify: `apps/api/src/routes/index.ts`, `scripts/seed/*`, `scripts/restore/*`, `apps/api/tests/integration/harness/*`

**Interfaces:**
- Produces: `checkRepository` (was `formRepository`), `checkScheduleRepository` (was `taskTemplateRepository`), `checkOccurrenceService` / `checkOccurrenceRepository`, `checkRecordService` / `checkRecordRepository`, route objects `checkOccurrenceRoutes`, `checkRecordRoutes`, `onDemandRecordRoutes` (unchanged name), type `CheckWithLatestVersion` (was `FormWithLatestVersion`). Method names follow the identifier rule (`findActiveTemplateIdsByForm` → `findActiveScheduleIdsByCheck`, `archiveActiveTemplatesByForm` → `archiveActiveSchedulesByCheck`, `lockActiveFormOnDemand` → `lockActiveCheckOnDemand`, `assertTemplatesFitAppliesTo` → `assertSchedulesFitAppliesTo`).
- Fixture: `SeededOrg.forms` → `checks`, `annexForms` → `annexChecks`, `templates` → `schedules`.
- OpenAPI tags and descriptions and thrown messages say "check" / "schedule" (`"Form not found"` → `"Check not found"`, `"A form with this name already exists"` → `"A check with this name already exists"`, the applies-to conflict → `"Schedules of this check cover items that would no longer fit; change them first"`).
- Shared type and schema names, payload field names, URL paths and error codes are untouched here.

- [ ] **Step 1: Rename** with `git mv`, then identifiers by the rule; update imports.
- [ ] **Step 2: Verify.** `pnpm turbo lint typecheck test --filter=@haccp/api && pnpm --filter @haccp/api test:integration && pnpm test:discovery` — PASS. `find apps/api/src apps/api/tests \( -name 'form.*' -o -name 'forms' -o -name 'forms-*' -o -name 'task-*' \) -print` — no output. `grep -rnE "(form|taskTemplate|taskOccurrence|taskRecord)(Repository|Service|Routes)\b" apps/api` — no output.
- [ ] **Step 3: Commit** `refactor(api): fold forms and tasks into check modules`.

### Task 9: Rename the shared package and the API contract

Shared types flow into both apps, so this lands in one commit across `packages/shared`, `apps/api`, `apps/web` and `e2e`.

**Files:**
- `packages/shared/src/schemas/`: `task-template.ts` → `check-schedule.ts`, `task-occurrence.ts` → `check-occurrence.ts`, `task-record.ts` → `check-record.ts` (tests follow); `form.ts` keeps the questions and loses the check row to `check.ts`; `lib/form-library.ts` → `lib/check-library.ts`; `index.ts`
- `apps/api`: every route file, mapper, `routes/index.ts`, `vercel.json`
- `apps/web`, `e2e`: every importer of a renamed export or reader of a renamed field

**Interfaces:**
- Moves from `form.ts` to `check.ts`, renamed: `FORM_CATEGORY(_VALUES)` → `CHECK_CATEGORY(_VALUES)`, `formCategorySchema` → `checkCategorySchema`, `FormCategory` → `CheckCategory`; `FORM_APPLIES_TO(_VALUES)` → `CHECK_APPLIES_TO(_VALUES)`, `formAppliesToSchema` → `checkAppliesToSchema`, `FormAppliesTo` → `CheckAppliesTo`; `FORM_NAME_MAX_LENGTH` → `CHECK_NAME_MAX_LENGTH`; `TemplateTargetsIssue` → `ScheduleTargetsIssue`; `checkTemplateTargets` → `checkScheduleTargets`; `createFormSchema` → `checkFieldsSchema` (not exported if only `check.ts` uses it); `formIdParamSchema` → `checkIdParamSchema` (`{ checkId }`); `formVersionResponseSchema` / `FormVersionResponse` → `checkVersionResponseSchema` / `CheckVersionResponse`; `formResponseSchema` / `FormResponse` → `checkDetailsSchema` / `CheckDetails`; `formVersionSummarySchema`, `FormVersionSummary`, `formVersionSummaryMapSchema`, `FormVersionSummaryMap` → `checkVersionSummary…`.
- `checkResponseSchema` becomes `{ check: checkDetailsSchema, schedules: z.array(checkScheduleResponseSchema) }`.
- `check-schedule.ts`: every `taskTemplate…` / `TaskTemplate…` / `TASK_TEMPLATE_…` export becomes `checkSchedule…` / `CheckSchedule…` / `CHECK_SCHEDULE_…`.
- `check-record.ts`: `taskRecord…` → `checkRecord…`; `onDemandFormParamSchema` / `OnDemandFormParam` → `onDemandCheckParamSchema` / `OnDemandCheckParam` (`{ checkId }`).
- `check-library.ts`: `StarterForm` → `StarterCheck`, `getStarterForms` → `getStarterChecks`.
- Payload fields everywhere (check, Today, Records, record write): `formId` → `checkId`, `formVersionId` → `checkVersionId`, `taskTemplateId` → `checkScheduleId`, and any `formName` / `formCategory`-style field by the same rule.
- Error codes: `FORM_NAME_EXISTS` → `CHECK_NAME_EXISTS`, `FORM_ON_DEMAND` → `CHECK_ON_DEMAND`, `FORM_APPLIES_TO_IN_USE` → `CHECK_APPLIES_TO_IN_USE`, `FORM_VERSION_CHANGED` → `CHECK_VERSION_CHANGED`, `TASK_RECORD_ALREADY_EXISTS` → `CHECK_RECORD_ALREADY_EXISTS`. `FORM_FIELD_PARAMETER_CHANGED` stays.
- Paths: `/locations/:locationId/checks/{checkId}`; `/locations/:locationId/today/forms/{formId}/records` → `/locations/:locationId/today/checks/{checkId}/records`; `/internal/task-occurrences/materialize` → `/internal/check-occurrences/materialize`, in `routes/index.ts` **and** `apps/api/vercel.json` together.

- [ ] **Step 1: Rename the shared package** and its barrel; `pnpm --filter @haccp/shared build`.
- [ ] **Step 2: Follow the compiler** through `apps/api`, `apps/web` and `e2e` until `pnpm turbo typecheck` is clean; update the paths and `vercel.json`.
- [ ] **Step 3: Verify.** `pnpm turbo lint typecheck test && pnpm --filter @haccp/api test:integration && pnpm test:discovery` — PASS. `grep -rnE "formId|formVersionId|taskTemplateId|FORM_(NAME_EXISTS|ON_DEMAND|APPLIES_TO|VERSION_CHANGED|CATEGORY|NAME_MAX)|TASK_(RECORD|TEMPLATE)|[Tt]askTemplate|[Tt]askRecord|[Ff]ormResponse|[Ff]ormVersion|StarterForm|/today/forms|task-occurrences" packages/shared/src apps/api/src apps/api/tests apps/api/vercel.json apps/web/src e2e --include='*.ts' --include='*.tsx' --include='*.json' --exclude-dir=node_modules` — no output.
- [ ] **Step 4: Commit** `refactor: rename the check contract across shared, api and web`.

### Task 10: Rename the web

**Files:**
- Move `apps/web/src/features/forms/**` into `apps/web/src/features/checks/**`, keeping sub-paths (`components/builder/…`, `components/create/…`, `hooks/…`, `lib/…`); rename `form-builder.tsx` → `check-builder.tsx` (`FormBuilder` → `CheckBuilder`), `form-card.tsx` → `check-card.tsx`, `form-settings-fields.tsx` → `check-settings-fields.tsx`, `form-create-view.tsx` → `check-create-view.tsx`, `lib/form-builder.ts` → `lib/check-builder.ts` (+ test). `form-preview.tsx` keeps its name: it renders the form.
- Move `apps/web/src/features/task-templates/**` into `apps/web/src/features/checks/**`: `lib/task-draft.ts` → `lib/schedule-draft.ts` (`TaskDraft` → `ScheduleDraft`), `lib/task-summary.ts` → `lib/schedule-summary.ts`, `lib/form-helpers.ts` → `lib/schedule-fields.ts`, the rest under their own names (+ tests). Delete both emptied folders.
- Rename route folder `app/[locale]/(dashboard)/dashboard/(admin)/checks/[formId]/` → `checks/[checkId]/`
- Delete: `app/[locale]/(dashboard)/dashboard/(admin)/forms/` (both pages) and `task-templates/`
- Rename: `e2e/support/forms.ts` → `e2e/support/checks.ts`, `e2e/support/tasks.ts` → `e2e/support/schedules.ts`; `data-testid` values by the identifier rule, in the component and the spec together

**Interfaces:**
- Produces: route param `checkId`; `checkPath(checkId)` unchanged in shape. Component, hook and prop names follow the identifier rule (`initialForms` → `initialChecks`, `mode={{ kind: "edit", form }}` → `{ kind: "edit", check }`).
- Where a moved file would collide with one already in `features/checks`, the moved one takes a `schedule-` or `check-` prefix that says what it is; never an `index.ts`.

- [ ] **Step 1: Move and rename** with `git mv`; fix imports; rename the route param; delete the three redirect pages after confirming nothing links to them (`grep -rn "dashboard/forms\|dashboard/task-templates\|/task-templates" apps/web/src e2e` shows only the pages themselves).
- [ ] **Step 2: Verify.** `pnpm turbo lint typecheck test --filter=@haccp/web --filter=e2e && pnpm test:discovery && pnpm --filter @haccp/web build` — PASS. `ls apps/web/src/features` shows no `forms` or `task-templates`. `find apps/web/src e2e -path '*/node_modules' -prune -o \( -name '*task-*' -o -name '*form-builder*' -o -name '*forms*' \) -print` — no output.
- [ ] **Step 3: Commit** `refactor(web): fold form and task features into checks`.

### Task 11: Rename the message groups

**Files:**
- Modify: `apps/web/messages/en.json`, `apps/web/messages/bg.json`, every `useTranslations(...)` / `getTranslations(...)` call on the moved groups

**Interfaces:**
- `FormsPage.*` → `ChecksPage.*` (its children `duplicateSuggestedName`, `builder`, `preview`, `publish`, `create` do not collide with `ChecksPage`'s).
- `TasksPage.*` → `ChecksPage.schedule.*`.
- `Forms.*` → `Checks.*`.
- No string value changes. Key count per locale is unchanged by this task and the two files stay at parity.

- [ ] **Step 1: Record the count**: `node -e 'const c=o=>typeof o==="object"?Object.values(o).reduce((a,v)=>a+c(v),0):1;for(const l of["en","bg"])console.log(l,c(require("./apps/web/messages/"+l+".json")))'`.
- [ ] **Step 2: Move the groups** in both files and update every namespace string.
- [ ] **Step 3: Verify.** The count command prints the same two numbers; `pnpm --filter @haccp/web test && pnpm turbo lint typecheck --filter=@haccp/web` — PASS. `grep -rnE "\"(FormsPage|TasksPage|Forms)[\".]" apps/web/src apps/web/messages` — no output.
- [ ] **Step 4: Commit** `refactor(web): move form and task messages under checks`.

---

### Task 12: Sweep, docs, local database, verification

**Files:**
- Modify: `CLAUDE.md`, `apps/api/drizzle/README.md`, `e2e/README.md`, and whatever the sweep finds

- [ ] **Step 1: Sweep for leftovers.** Must print nothing:

```bash
grep -rnEi "task[-_ ]?(template|occurrence|record)|form[-_ ]?version|\bform_?id\b|formId|\b(Form|form)(Repository|Service|Routes|Response|ListItem)\b" \
  apps packages e2e CLAUDE.md --include='*.ts' --include='*.tsx' --include='*.json' --include='*.sql' --include='*.md' --include='*.yml' \
  --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.next --exclude-dir=.turbo
```

Dated history entries in `apps/api/drizzle/README.md` are exempt: they describe what the tables were called then. Then review by hand every hit of `grep -rnw "forms\|form" apps/api/src apps/web/src packages/shared/src e2e --include='*.ts' --include='*.tsx'`: each must mean the questions or an HTML form. Fix what does not.

- [ ] **Step 2: Update the docs.** `CLAUDE.md`: the multi-tenancy line (a location owns its checks, equipment and schedules), the Forms and Targets gotchas, module and feature names, the message key count from Task 11's command. `apps/api/drizzle/README.md`: a history entry dated the day of the work — the chain was reset to a regenerated `0000_baseline.sql` for location-owned checks and the rename of form and task tables to check tables; no data kept; every database is recreated empty. `e2e/README.md`: renamed helpers and specs.

- [ ] **Step 3: Recreate the local database.** First confirm the effective URL is local: `grep -h "^DATABASE_URL\|^DIRECT_DATABASE_URL" apps/api/.env.local` must show `localhost` or `127.0.0.1`; if it does not, stop and ask. Then `pnpm docker:reset && pnpm docker:up`, wait until `docker compose ps` shows Postgres healthy, and run `pnpm db:migrate && pnpm --filter @haccp/api db:restore --seed`. This wipes the local Postgres and Redis volumes, as agreed. Expect the restore to report each Clerk organization restored and seeded.

- [ ] **Step 4: Verify everything.** `pnpm format:check && pnpm turbo lint typecheck test build && pnpm test:discovery && pnpm --filter @haccp/api test:integration && pnpm --filter @haccp/api db:check && pnpm knip && pnpm audit --prod --audit-level=high` — all PASS, `db:check` generating nothing.

- [ ] **Step 5: Walk through it in a browser**, signed in as an admin of an organization with two locations (see `e2e/README.md` for the seeded users): create a check at location A and confirm it is absent at B; create the same name at B; edit A's questions and confirm B's check is unchanged on Today; make an unsaved edit, switch location, cancel (still on the check, switcher back on A), switch again and confirm (lands on B's list); open A's check URL while B is active (not found); delete A's check and confirm B's remains. Report what was seen, with screenshots.

- [ ] **Step 6: Commit** `docs: describe location-owned checks`. Then tell Simeon the branch is ready and that the hosted database must be recreated empty **before** the PR merges: `migrate.yml` runs on push to `main` and the old ledger does not match the new baseline.
