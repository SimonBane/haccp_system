# Check Reminders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin can give a check up to five reminders, before, at or after its check times, and they are stored in a table that later modules can share.

**Architecture:** One `reminders` table with a real foreign key to the check. Reminders travel inside the existing check save and check responses; there are no new routes. A small repository syncs them by offset so unchanged rows survive a save. The web keeps them in the schedule draft and edits them in the When panel.

**Tech Stack:** Drizzle + Postgres 16, Hono + `@hono/zod-openapi`, Zod v4, Next.js 16 / React 19, next-intl v4, Vitest (unit + integration harness).

**Spec:** `docs/superpowers/specs/2026-12-22-reminders-design.md`. Read it first; this plan argues from it.

## Global Constraints

- Two pull requests. **PR 1** (Tasks 1–2) is branch `feat/reminders`. **PR 2** (Tasks 3–4) is branch `feat/reminders-editor`, cut from `feat/reminders`, and stays unmerged until sending works.
- Commits are Conventional Commits, authored by the user only: no `Co-Authored-By` trailer and no Claude attribution anywhere. Run the commit steps only once the user has approved this plan for execution. Before Task 1, commit the spec and this plan: `docs(reminders): design and plan for check reminders`.
- `pnpm db:migrate` may be run against the local Docker database only, approved by the user on 2026-12-23; confirm the target host first. Never run `drizzle-kit push`. The integration harness migrates its own `haccp_test` database.
- Migrations are generated, never hand-written, and `meta/` is committed with the `.sql`.
- Offsets are whole minutes: negative before the check time, 0 at it, positive after; −1440 to 1440. At most 5 per check, no repeats.
- Reminders never read or change the completion window.
- A check with no schedule has no reminders.
- On update, `reminders` left out means unchanged; `[]` removes them all.
- `@haccp/shared` is consumed from `dist/`: after editing it, run `pnpm --filter @haccp/shared build` before running `vitest` or `tsc` in an app. New exports need a manual entry in `packages/shared/src/index.ts`.
- API: service → repository → mapper; no N+1; multi-statement writes in a transaction; imports carry `.js`.
- Web: compose `@/components/ui/*` only; types from `@haccp/shared`; every string in both `apps/web/messages/en.json` and `bg.json` at key parity.
- Comments: one short line, only for a non-obvious why.
- Format only the files you touched (`pnpm exec prettier --write <files>`).
- Commands: one API unit file `pnpm --filter @haccp/api exec vitest run <path>`; integration `pnpm docker:up`, then `pnpm --filter @haccp/api test:integration <path>`; web `pnpm --filter @haccp/web exec vitest run <path>`.

## Review Focus

1. **A request with a repeated, fractional or out-of-range offset:** 400, never a 500 from the database. (Task 2)
2. **Several checks at one location, some with reminders and some without:** the list gives each check its own, and `[]` to the rest. (Task 2)
3. **A location is deleted after its checks were:** still 204; reminders don't block it. (Task 2)
4. **Scheduled → Anytime → Scheduled before saving:** the picked reminders are still there. Saving while on Anytime sends none. (Task 3)
5. **Saving twice without reloading the page:** the second save keeps the reminders, and the editor shows no unsaved changes after the first. (Task 3)

---

## File map

| File | Change |
| --- | --- |
| `apps/api/src/core/db/schema/reminders.ts` | Create: the table (T1) |
| `apps/api/src/core/db/schema/{index,schema.test}.ts` | Export and key test (T1) |
| `apps/api/drizzle/0001_add_reminders.sql`, `meta/*` | Generated (T1) |
| `apps/api/tests/integration/db-constraints.integration.test.ts` | Reminder rules (T1) |
| `packages/shared/src/schemas/reminder.ts`, `reminder.test.ts` | Create: limits and schemas (T2) |
| `packages/shared/src/schemas/check-save.ts`, `check-save.test.ts`, `index.ts` | `reminders` in the save and the response (T2) |
| `apps/api/src/modules/reminders/reminder.repository.ts` | Create: all reminder SQL (T2) |
| `apps/api/src/modules/checks/check.{service,routes}.ts`, `check.service.test.ts` | Read, write and delete reminders with the check (T2) |
| `apps/api/tests/integration/check-reminders.integration.test.ts` | Create (T2) |
| `apps/api/tests/integration/locations.integration.test.ts` | Location delete case (T2) |
| `apps/web/src/features/checks/lib/{schedule-draft,check-plan}.ts`, `check-plan.test.ts` | Reminders in the draft (T3) |
| `apps/web/src/features/checks/components/builder/check-builder.tsx` | Create sends `[]` (T2); full wiring (T3) |
| `apps/web/src/app/[locale]/(dashboard)/dashboard/(admin)/checks/[checkId]/page.tsx` | Passes the saved reminders (T3) |
| `apps/web/src/features/checks/lib/reminder-options.ts`, `reminder-options.test.ts` | Create: options, sorting, labels (T4) |
| `apps/web/src/features/checks/components/builder/reminders-picker.tsx`, `when-fields.tsx` | Create the picker; show it under Times (T4) |
| `apps/web/messages/{en,bg}.json` | 7 keys (T4) |
| `CLAUDE.md` | Reminders entry (T2), message count (T4) |

---

## PR 1: database and API

### Task 1: The `reminders` table

**Files:**
- Create: `apps/api/src/core/db/schema/reminders.ts`
- Modify: `apps/api/src/core/db/schema/index.ts`, `apps/api/src/core/db/schema/schema.test.ts`
- Generate: `apps/api/drizzle/0001_add_reminders.sql`, `apps/api/drizzle/meta/*`
- Test: `apps/api/tests/integration/db-constraints.integration.test.ts`

**Interfaces:**
- Produces: `reminders` table with columns `id`, `organizationId`, `locationId`, `checkId`, `offsetMinutes`, `createdAt` (all not null); types `Reminder`, `NewReminder`.

- [ ] **Step 1: Write the failing schema test** in `schema.test.ts`. It is its own test: the existing check-table list requires that there is no `organization_id`.

```ts
it("pins a reminder to its check's location and that location's organization", () => {
  expect(keyNames("reminders")).toEqual(
    expect.arrayContaining([
      "reminders_check_location_fk",
      "reminders_location_organization_fk",
      "reminders_check_id_offset_minutes_unique",
    ]),
  );
});
```

- [ ] **Step 2: Run it.** `pnpm --filter @haccp/api exec vitest run src/core/db/schema/schema.test.ts`. Expected: FAIL with `no table reminders`.

- [ ] **Step 3: Create the table** in `reminders.ts`, in the style of `check-schedule-targets.ts`, with `.enableRLS()`, and export it from `index.ts` after `check-schedule-targets.js`.

| Name | Definition |
| --- | --- |
| `reminders_location_organization_fk` | `(location_id, organization_id)` → `locations (id, organization_id)`, restrict |
| `reminders_check_location_fk` | `(check_id, location_id)` → `checks (id, location_id)`, cascade |
| `reminders_check_id_offset_minutes_unique` | unique `(check_id, offset_minutes)` |
| `reminders_offset_minutes_range` | check: `offset_minutes BETWEEN -1440 AND 1440` |

`offset_minutes` is `integer`. There is no `updated_at`: rows are only inserted and deleted. Comment on `organizationId`: `/** Implied by the location today; later kinds of reminder have none. */`

- [ ] **Step 4: Run the test again.** Expected: PASS.

- [ ] **Step 5: Generate the migration.** `pnpm --filter @haccp/api db:generate --name add_reminders`. Expected: `0001_add_reminders.sql` that only creates `reminders` with its keys and RLS, and touches no other table. Then `pnpm --filter @haccp/api db:check`. Expected: "No schema changes, nothing to migrate".

- [ ] **Step 6: Add the constraint tests** to `db-constraints.integration.test.ts`, using its `world` and `codeFor`, with this helper:

```ts
const reminder = (overrides: Partial<NewReminder> = {}): NewReminder => ({
  organizationId: world.alpha.organizationId,
  locationId: world.alpha.locations.main.id,
  checkId: world.alpha.checks.cleaning.id,
  offsetMinutes: -10,
  ...overrides,
});
const insertReminder = (overrides?: Partial<NewReminder>) =>
  codeFor(db.insert(reminders).values(reminder(overrides)));
```

| Test | Assertion |
| --- | --- |
| `accepts a reminder for a check at its own location` | `await insertReminder()` is `null` |
| `refuses a reminder naming another location than its check's` | `{ locationId: world.alpha.locations.annex.id }` → `FOREIGN_KEY_VIOLATION` |
| `refuses a reminder naming another organization` | `{ organizationId: world.beta.organizationId }` → `FOREIGN_KEY_VIOLATION` |
| `refuses the same offset twice on one check, but allows it on another check` | second `insertReminder()` → `UNIQUE_VIOLATION`; `{ checkId: world.alpha.checks.fridgeCheck.id }` → `null` |
| `refuses an offset more than a day away` | `-1441` and `1441` → `CHECK_VIOLATION`; `-1440` and `1440` → `null` |

- [ ] **Step 7: Run them.** `pnpm docker:up`, then `pnpm --filter @haccp/api test:integration tests/integration/db-constraints.integration.test.ts`. Expected: PASS.

- [ ] **Step 8: Commit.**

```bash
git add apps/api/src/core/db/schema apps/api/drizzle apps/api/tests/integration/db-constraints.integration.test.ts
git commit -m "feat(reminders): add the reminders table"
```

### Task 2: Reminders saved and returned with a check

**Files:**
- Create: `packages/shared/src/schemas/reminder.ts`, `packages/shared/src/schemas/reminder.test.ts`, `apps/api/src/modules/reminders/reminder.repository.ts`, `apps/api/tests/integration/check-reminders.integration.test.ts`
- Modify: `packages/shared/src/schemas/check-save.ts`, `packages/shared/src/index.ts`, `apps/api/src/modules/checks/check.service.ts`, `apps/api/src/modules/checks/check.routes.ts`, `apps/web/src/features/checks/components/builder/check-builder.tsx`, `CLAUDE.md`
- Test: `packages/shared/src/schemas/check-save.test.ts`, `apps/api/src/modules/checks/check.service.test.ts`, `apps/api/tests/integration/locations.integration.test.ts`

**Interfaces:**
- Consumes: `reminders` from Task 1.
- Produces, from `@haccp/shared`:
  - `REMINDER_OFFSET_LIMIT_MINUTES = 1440`, `CHECK_MAX_REMINDERS = 5`
  - `reminderInputSchema`, `type ReminderInput = { offsetMinutes: number }`
  - `reminderResponseSchema`, `type ReminderResponse = { offsetMinutes: number }`
  - `checkRemindersSchema`: an array of inputs, at most 5, no repeated offset
  - `CreateCheckInput.reminders: ReminderInput[]`, `UpdateCheckInput.reminders?: ReminderInput[]`, `CheckResponse.reminders: ReminderResponse[]` sorted by offset
- Produces, in the API:
  - `reminderRepository.findByCheckIds(db: DbClient, checkIds: string[]): Promise<{ checkId: string; offsetMinutes: number }[]>`, ordered by offset
  - `reminderRepository.syncForCheck(db: DbClient, check: { organizationId: string; locationId: string; checkId: string }, offsets: number[]): Promise<void>`
  - `CheckScope` gains `organizationId: string`

- [ ] **Step 1: Write the failing shared tests.** In `reminder.test.ts`:

```ts
const parses = (...offsets: number[]) =>
  checkRemindersSchema.safeParse(
    offsets.map((offsetMinutes) => ({ offsetMinutes })),
  ).success;

it("accepts offsets before, at and after the check time, up to a day away", () => {
  expect(parses(-1440, -10, 0, 30, 1440)).toBe(true);
});
it("refuses offsets beyond a day, fractions and repeats", () => {
  expect(parses(-1441)).toBe(false);
  expect(parses(1441)).toBe(false);
  expect(parses(10.5)).toBe(false);
  expect(parses(-10, -10)).toBe(false);
});
it("accepts at most five", () => {
  expect(parses(-30, -10, -5, 0, 5)).toBe(true);
  expect(parses(-30, -10, -5, 0, 5, 10)).toBe(false);
});
```

In `check-save.test.ts`, with that file's `check` and `schedule`, plus `const base = { updatedAt: "2026-12-01T08:00:00.000Z", schedules: [] }`:

| Test | Assertion |
| --- | --- |
| `defaults a new check to no reminders` | `createCheckSchema.parse(check).reminders` equals `[]` |
| `tells a save that leaves reminders out from one that clears them` | `updateCheckSchema.parse({ ...check, base }).reminders` is `undefined`; with `reminders: []` it equals `[]` |
| `refuses reminders on a check with no schedule` | create and update with `reminders: [{ offsetMinutes: -10 }]` and `schedules: []` both fail with `issues[0].path` equal to `["reminders"]`; create with `schedules: [schedule()]` succeeds |

- [ ] **Step 2: Run them.** `pnpm --filter @haccp/shared exec vitest run src/schemas/reminder.test.ts src/schemas/check-save.test.ts`. Expected: FAIL, `reminder.js` not found.

- [ ] **Step 3: Implement the shared contract.** `reminder.ts` as in Interfaces. In `check-save.ts`: create takes `checkRemindersSchema.default([])`, update takes `checkRemindersSchema.optional()`, `checkResponseSchema` gains `reminders: z.array(reminderResponseSchema)`, and both save schemas get a second refinement, `remindersNeedSchedule`, that raises on path `["reminders"]`. Comment on the update field: `/** Left out keeps the stored ones, so a tab opened before reminders existed cannot wipe them. */` Export everything from `index.ts`.

- [ ] **Step 4: Run the shared tests, then build.** Expected: PASS. Then `pnpm --filter @haccp/shared build`.

- [ ] **Step 5: Write the failing integration tests** in `check-reminders.integration.test.ts`, with the harness's `createCheck`, `saveCheck`, `getCheck`, `listChecks`, `postCheck` and `deleteCheck`, one `seedOrganization` per test, and:

```ts
const daily = { weekdays: [...EVERY_DAY], scheduledTimes: ["23:45"] };
const at = (...offsets: number[]) =>
  offsets.map((offsetMinutes) => ({ offsetMinutes }));
const cleaning = (draft: CheckDraft = {}): CheckDraft => ({
  category: "cleaning",
  appliesTo: "location",
  definition: CLEANING_DEFINITION,
  schedules: [daily],
  ...draft,
});
const stored = (checkId: string) =>
  db
    .select()
    .from(reminders)
    .where(eq(reminders.checkId, checkId))
    .orderBy(asc(reminders.offsetMinutes));
```

| Test | Assertion |
| --- | --- |
| `creates a check with its reminders, sorted by offset` | created with `at(30, -10)`: response and `getCheck` give `at(-10, 30)`; stored rows carry the organization, location and check ids |
| `adds and removes reminders and leaves the kept one's row alone` | from `at(-10, 30)`, save `at(-10, 5)`: response is `at(-10, 5)`; the −10 row has the same `id` and `createdAt` as before |
| `keeps reminders when a save leaves them out` | `saveCheck` with only a new `name`: `at(-10, 30)` still returned |
| `clears reminders with an empty list` | `reminders: []`: response `[]`, no stored rows |
| `drops reminders when the last schedule goes, even if the save leaves them out` | `schedules: []` without `reminders`: response `[]`, no stored rows |
| `drops reminders when the check becomes logged when needed` | `{ onDemand: true, schedules: [] }`: no stored rows |
| `drops reminders when the check is deleted` | `deleteCheck` is 204, no stored rows |
| `refuses reminders without a schedule, repeats, fractions and offsets beyond a day` | `postCheck` is 400 for `cleaning({ schedules: [], reminders: at(-10) })`, and for `cleaning` with `at(-10, -10)`, `at(10.5)` and `at(1441)` |
| `publishes nothing and leaves upcoming checks alone when only reminders change` | `latestVersion.id` and the ids in `check_occurrences` for the schedule are the same before and after |
| `refuses a save over someone else's reminder change` | load a base, save `at(5)` through `saveCheck`, then PUT with the old base: 409 with `API_ERROR_CODE.CHECK_CHANGED`, stored offsets still `[5]` |
| `lists each check with its own reminders` | three checks with `at(-10)`, `at(0, 5)` and none: `listChecks` matches each by check id |

In `locations.integration.test.ts`, extend `deletes a location whose checks and items were all deleted…` by adding `reminders: [{ offsetMinutes: -10 }]` to its `createCheck`, and add this test:

```ts
it("is not held up by a reminder left on a deleted check", async () => {
  const kiosk = await createLocation("Kiosk");
  const { check } = await createCheck(asAdmin(org), kiosk.id);
  await deleteCheck(asAdmin(org), kiosk.id, check.id);
  await db.insert(reminders).values({
    organizationId: org.organizationId,
    locationId: kiosk.id,
    checkId: check.id,
    offsetMinutes: 5,
  });

  expect((await deleteLocation(kiosk.id)).status).toBe(204);
});
```

- [ ] **Step 6: Run them.** `pnpm --filter @haccp/api test:integration tests/integration/check-reminders.integration.test.ts`. Expected: FAIL, the response has no `reminders`.

- [ ] **Step 7: Implement `reminder.repository.ts`** with the two functions in Interfaces. `syncForCheck` deletes the check's rows whose offset isn't listed (all of them for `[]`), then inserts the listed ones with `onConflictDoNothing` on `(checkId, offsetMinutes)`. Comment: `/** Kept rows are not rewritten: a sent log will refer to them by id. */`

- [ ] **Step 8: Wire the check service and routes.**
  - `scopeOf` in `check.routes.ts` adds `organizationId: getCurrentOrganization(c).id`.
  - `create`: after the check's schedules are written, `syncForCheck` with the input's offsets.
  - `update`: inside the transaction, `[]` when `input.schedules` is empty; otherwise the input's offsets; no call when `input.reminders` is `undefined`.
  - `delete`: `syncForCheck(tx, …, [])` in the same transaction, because deleting only archives the check and the cascade never runs.
  - `findCheck` and `list` load reminders with `findByCheckIds`, in the same `Promise.all` as `findTargetsByScheduleIds`. `list` groups them with a `Map`.

- [ ] **Step 9: Update `check.service.test.ts`.** Mock `../reminders/reminder.repository.js` with `findByCheckIds` resolving to `[]` and `syncForCheck`; add `organizationId` to `scope`. Add the test `leaves reminders alone when a save with a schedule does not mention them`: mock `checkScheduleRepository.insert` and `replaceTargets`, save one location-wide schedule with no `reminders`, and expect `syncForCheck` not to have been called.

- [ ] **Step 10: Keep the web compiling.** In `check-builder.tsx`'s `save()`, the create branch sends `input: { ...input, reminders: [] }`. The update branch sends no `reminders`, so an edit in the current editor can't wipe any.

- [ ] **Step 11: Document it.** Add this under "Conventions & gotchas" in `CLAUDE.md`, after **Checks**, and trim at least as many lines from the prose around it:

```md
- **Reminders** (`reminders`): minutes from each of a check's times (negative before), saved with the
  check. They are per check, never per item, and ignore the completion window; a check without a
  schedule has none. The save syncs by offset so a kept reminder keeps its row. Other modules join
  this table by adding their own link column and composite key. Nothing sends them yet: see
  `docs/superpowers/specs/2026-12-22-reminders-design.md`.
```

- [ ] **Step 12: Verify everything.** `pnpm turbo lint typecheck test`, `pnpm --filter @haccp/api test:integration`, `pnpm turbo build --filter=@haccp/api`, `pnpm test:discovery`, `pnpm --filter @haccp/api db:check`, `pnpm format:check`. Expected: all pass, and `db:check` generates nothing.

- [ ] **Step 13: Commit.**

```bash
git add packages/shared/src apps/api apps/web/src/features/checks/components/builder/check-builder.tsx CLAUDE.md
git commit -m "feat(reminders): save reminders with a check"
```

**PR 1 stops here.** Offer to push `feat/reminders` and open the pull request. Merging it applies the migration to the hosted database; it only adds a table, so nothing needs resetting.

---

## PR 2: the check editor

Start with `git checkout -b feat/reminders-editor` from `feat/reminders`.

### Task 3: Reminders in the editor's draft and save

**Files:**
- Modify: `apps/web/src/features/checks/lib/schedule-draft.ts`, `apps/web/src/features/checks/lib/check-plan.ts`, `apps/web/src/features/checks/components/builder/check-builder.tsx`, `apps/web/src/app/[locale]/(dashboard)/dashboard/(admin)/checks/[checkId]/page.tsx`
- Test: `apps/web/src/features/checks/lib/check-plan.test.ts`

**Interfaces:**
- Consumes: `ReminderInput`, `ReminderResponse`, `CheckResponse.reminders` from Task 2.
- Produces:
  - `ScheduleDraft.reminders: number[]`, sorted offsets; `[]` from `emptyDraft()` and `draftFromSchedule()`
  - `loadPlan(onDemand: boolean, schedules: readonly CheckScheduleResponse[], reminders: readonly ReminderResponse[]): PlanState`
  - `planReminders(state: PlanState): ReminderInput[]`

- [ ] **Step 1: Write the failing tests** in `check-plan.test.ts`, and pass `[]` as the third argument in the existing `loadPlan` calls.

```ts
describe("reminders", () => {
  const stored = [{ offsetMinutes: -10 }, { offsetMinutes: 30 }];
  const loaded = () => loadPlan(false, [makeSchedule()], stored);
  const withDraft = (state: PlanState, draft: CheckPlan): PlanState => ({
    ...state,
    draft,
  });

  it("loads a check's reminders and sends them back unchanged", () => {
    const state = loaded();
    expect(state.draft.draft.reminders).toEqual([-10, 30]);
    expect(planReminders(state)).toEqual(stored);
    expect(samePlan(state.draft, state.saved)).toBe(true);
  });

  it("counts a changed reminder as an unsaved change", () => {
    const { draft, saved } = loaded();
    const changed = { ...draft, draft: { ...draft.draft, reminders: [-10] } };
    expect(samePlan(changed, saved)).toBe(false);
  });

  it("keeps them while the check is switched to Anytime and back, but saves none on Anytime", () => {
    const state = loaded();
    const anytime = withDraft(state, { ...state.draft, when: "on_demand" });
    expect(planReminders(anytime)).toEqual([]);
    const back = withDraft(state, { ...anytime.draft, when: "scheduled" });
    expect(planReminders(back)).toEqual(stored);
  });

  it("drops them with the schedule", () => {
    expect(withoutSchedule(loaded()).draft.reminders).toEqual([]);
  });
});
```

- [ ] **Step 2: Run them.** `pnpm --filter @haccp/web exec vitest run src/features/checks/lib/check-plan.test.ts`. Expected: FAIL, `planReminders` is not exported.

- [ ] **Step 3: Implement the draft.** `loadPlan` puts the offsets on the kept schedule's draft; with no schedule the draft is `emptyDraft()`. `planReminders` returns `[]` unless `when` is `"scheduled"`. Comment on `ScheduleDraft.reminders`: `/** Minutes from each time; stored on the check, but meaningless without its schedule. */`

- [ ] **Step 4: Run the tests again.** Expected: PASS, along with `schedule-draft.test.ts`.

- [ ] **Step 5: Wire the editor.** `CheckBuilder` gains `initialReminders?: ReminderResponse[]`, passed by the edit page from `found.reminders` and used in the initial `loadPlan` in edit mode (`[]` otherwise). `save()` puts `reminders: planReminders(plan)` in the shared `input`, replacing Task 2's `reminders: []`. After a save, `loadPlan` receives `response.reminders`, which is what makes a second save safe.

- [ ] **Step 6: Verify.** `pnpm turbo lint typecheck test --filter=@haccp/web...`. Expected: PASS.

- [ ] **Step 7: Commit.**

```bash
git add apps/web/src
git commit -m "feat(checks): carry reminders through the check editor"
```

### Task 4: The Reminders group in the When panel

**Files:**
- Create: `apps/web/src/features/checks/lib/reminder-options.ts`, `apps/web/src/features/checks/lib/reminder-options.test.ts`, `apps/web/src/features/checks/components/builder/reminders-picker.tsx`
- Modify: `apps/web/src/features/checks/components/builder/when-fields.tsx`, `apps/web/messages/en.json`, `apps/web/messages/bg.json`, `CLAUDE.md`

**Interfaces:**
- Consumes: `ScheduleDraft.reminders` from Task 3; `CHECK_MAX_REMINDERS` from Task 2; `useScheduleLabels().duration(minutes)`.
- Produces, in `reminder-options.ts`:
  - `REMINDER_OFFSETS = [-60, -30, -10, -5, 0, 5, 10, 30, 60] as const`
  - `unusedReminderOffsets(chosen: readonly number[]): number[]`
  - `addReminder(chosen: readonly number[], offset: number): number[]`
  - `formatReminderOffset(offset: number, labels: ReminderLabels): string`, where `ReminderLabels = { duration: (minutes: number) => string; before: (duration: string) => string; after: (duration: string) => string; atTime: string }`
- Produces: `RemindersPicker({ value, onChange }: { value: number[]; onChange: (next: number[]) => void })`

- [ ] **Step 1: Write the failing tests** in `reminder-options.test.ts`:

```ts
const labels: ReminderLabels = {
  duration: (minutes) => (minutes === 60 ? "1 h" : `${minutes} min`),
  before: (duration) => `${duration} before`,
  after: (duration) => `${duration} after`,
  atTime: "At the check time",
};

it("offers the options not picked yet, in time order", () => {
  expect(unusedReminderOffsets([])).toEqual([-60, -30, -10, -5, 0, 5, 10, 30, 60]);
  expect(unusedReminderOffsets([-10, 0])).toEqual([-60, -30, -5, 5, 10, 30, 60]);
});
it("adds in time order and ignores one already picked", () => {
  expect(addReminder([-10, 30], 0)).toEqual([-10, 0, 30]);
  expect(addReminder([-10, 30], 30)).toEqual([-10, 30]);
});
it("keeps a saved offset that is not an option", () => {
  expect(addReminder([-45], -60)).toEqual([-60, -45]);
  expect(formatReminderOffset(-45, labels)).toBe("45 min before");
});
it("names before, at and after", () => {
  expect(formatReminderOffset(-60, labels)).toBe("1 h before");
  expect(formatReminderOffset(0, labels)).toBe("At the check time");
  expect(formatReminderOffset(5, labels)).toBe("5 min after");
});
```

- [ ] **Step 2: Run them.** `pnpm --filter @haccp/web exec vitest run src/features/checks/lib/reminder-options.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement `reminder-options.ts`.** Run the tests again. Expected: PASS.

- [ ] **Step 4: Add the messages** at `ChecksPage.schedule.builder.reminders` in both files:

| Key | en | bg |
| --- | --- | --- |
| `title` | Reminders | Напомняния |
| `description` | Everyone at this location is reminded, unless the check is already done. | Всички в тази локация получават напомняне, освен ако проверката вече е направена. |
| `add` | Add reminder | Добави напомняне |
| `before` | {duration} before | {duration} преди |
| `after` | {duration} after | {duration} след |
| `atTime` | At the check time | В часа на проверката |
| `remove` | Remove {reminder} | Премахни „{reminder}“ |

Change the key count in `CLAUDE.md` from 1073 to 1080.

- [ ] **Step 5: Build `RemindersPicker`.** One chip per offset, then the add button, wrapping like `TimesPicker`. A chip has the same outline, height and remove button as a time there, with `InputGroupText` for the label and `aria-label` from `remove`. "Add reminder" opens a `DropdownMenu` of `unusedReminderOffsets(value)`; choosing one calls `onChange(addReminder(value, offset))`. The button disappears at `CHECK_MAX_REMINDERS`, as "Add time" does at its limit. Nothing is preselected.

- [ ] **Step 6: Show it in `WhenFields`** as a third `SubPanel` after Times, with `BellIcon` and the `title` and `description` above, calling `onChange({ reminders: next })`. `WhenFields` only renders for a scheduled check, so the group is hidden otherwise.

- [ ] **Step 7: Verify.** `pnpm turbo lint typecheck test`, `pnpm turbo build --filter=@haccp/web`, `pnpm test:discovery`, `pnpm format:check`. Expected: PASS, including the message parity test.

- [ ] **Step 8: Check it in the running app.** Migrate the local database first. Signed in as an admin, at desktop and phone width, in both languages:
  1. Open a scheduled check, add "30 min after" then "10 min before": they appear in time order, and Save becomes available.
  2. Save, then change only the check's name and save again without reloading. Reload: both reminders are still there and nothing is unsaved.
  3. Add up to five: the add button goes; remove one: it returns.
  4. Remove the schedule and press Undo: the reminders come back.
  5. Switch to Anytime and save: reopening it as Scheduled shows none.

  Share screenshots of the panel at both widths.

- [ ] **Step 9: Commit.**

```bash
git add apps/web CLAUDE.md
git commit -m "feat(checks): choose a check's reminders in the editor"
```

**PR 2 stops here.** Offer to push it and open the pull request against `main` as a draft that says it waits for sending.
