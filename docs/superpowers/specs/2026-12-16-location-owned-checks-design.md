# Location-owned checks, renamed end to end — design

## Intent

A check is edited on a page that sits under the location switcher, but the form behind it belongs
to the whole organization. Changing its questions or name at one shop republishes it at every shop
with no warning, deleting it removes it everywhere, and there is no way to remove it from one shop
only. Nothing in the product uses the sharing: equipment, schedules, Today and Records are already
per location, and most customers have one location.

So a check becomes owned by one location. Editing or deleting it affects that location and nothing
else, which is what the page already implies.

While the schema is being rebuilt anyway, the old vocabulary goes too. "Form" and "task template"
describe an earlier product; the UI has said "check" since Forms and Tasks were merged. Every table,
column, module, type, route and message key takes the name of what it is.

## Goals

- A check (name, category, what it applies to, scheduled or when needed, its questions) belongs to
  exactly one location.
- Editing, deleting or switching a check to "when needed" never touches another location.
- The check / schedule split stays: one check can hold several schedules, each with its own items.
  The UI keeps showing one; the backend keeps the ability.
- One vocabulary everywhere: check, check version, check schedule, check occurrence, check record.
- One regenerated `0000_baseline.sql` holding the whole schema under the new names.

## Non-goals

- Copying checks from one location to another, or pushing a check to several locations. A new
  location starts with no checks. Add it when a chain asks.
- A UI for several schedules per check.
- Merging check and schedule into one table.
- Keeping any existing data. Every database is recreated empty.
- Changing how Today, Records, journals, limits or corrective actions behave, beyond what follows
  from ownership.

## Anti-goals

- A check, version, schedule, occurrence or record that can reference a row at another location.
  The database must refuse it, not only the API.
- A leftover `form*` / `task*` name that means "check". A half-renamed codebase is worse than either
  end state.
- A hand-edited migration or snapshot.

## Approaches

1. **Keep org-wide forms, add guard rails.** Warn "also used at N other locations" on edit, offer
   "save a copy for this location" and "remove from this location". Rejected: it adds dialogs to
   protect sharing that nobody uses.
2. **Location-owned, and merge form + task template into one `checks` table.** Simplest model, and
   it matches the one-schedule UI. Rejected: it gives up several schedules per check, which is
   cheap to keep now and expensive to reintroduce (a table split plus repointing occurrences and
   records).
3. **Location-owned, keep the split, rename everything, one new baseline.** Picked. Ownership fixes
   the actual risks; the split keeps the option; the rename and the baseline ride along because the
   database is being recreated anyway. Done as one change, by decision, rather than ownership first
   and rename second.

## Behaviour changes

Everything not listed here behaves as it does today.

- **Creating:** a check is created at the active location and exists only there.
- **Listing:** the Checks page shows the active location's checks. The "Scheduled at other
  locations" state and its count disappear. A check with no schedule that is not "when needed"
  remains possible and now simply means "not scheduled".
- **Names:** unique per location among active checks, ignoring case. Two locations may each have a
  "Fridge temperature".
- **Editing:** new questions, a new name or a new category apply to this location's check only.
- **When needed:** such a check appears on Today at its own location only. Switching a check to
  "when needed" stops its schedules at that location; the confirmation no longer says "at every
  location".
- **Deleting:** archives the check and its schedules at this location. The confirmation no longer
  says "at every location". Past records keep pointing at it.
- **Duplicate:** the copy is created at the same location.
- **Deleting a location:** still refused while the location has equipment, areas, checks or
  records.
- **Switching location:** the checks list is cached per location and refetched on switch.
- **Switching location inside the check editor** (new or existing check): the editor is left for
  the new location's Checks list, behind the existing unsaved-changes prompt. The "held for
  location X" banner, `isHeld` and the plan-holding logic behind them are deleted with their tests.
  The URL stays `/dashboard/checks/[checkId]` with no location in it.
- **Opening a link to another location's check:** not found.

## Data model

Rule: the first seven tables below carry `location_id`, and every reference between them is a
composite key that includes it, so the database pins a whole check (versions, schedules, items,
occurrences, records, readings) to one location. The two deviation tables have neither
`location_id` nor `organization_id` today and stay that way: they hang off the record by its
primary key and inherit its location.

| Now | New |
| --- | --- |
| `forms` | `checks` |
| `form_versions` | `check_versions` |
| `task_templates` | `check_schedules` |
| `task_template_targets` | `check_schedule_targets` |
| `task_occurrences` | `check_occurrences` |
| `task_records` | `check_records` |
| `task_record_readings` | `check_record_readings` |
| `task_record_deviations` | `check_record_deviations` |
| `task_record_deviation_answers` | `check_record_deviation_answers` |

Columns: `form_id` → `check_id`, `form_version_id` → `check_version_id`, `task_template_id` →
`check_schedule_id`, `task_record_id` → `check_record_id`. Every index, foreign key and check
constraint is renamed after its table and columns.

Structural changes beyond renaming:

- `checks` gains `location_id` (restrict on location delete) and a unique `(id, location_id)`.
  Active-name uniqueness becomes `(location_id, lower(name))` where not archived.
- `check_versions` gains `location_id` and references its check by `(check_id, location_id)`; it
  exposes a unique `(id, location_id)`.
- `check_schedules` references its check by `(check_id, location_id)`.
- `check_occurrences` and `check_records` reference their version by
  `(check_version_id, location_id)` instead of by organization.
- **`organization_id` is dropped from every table here that has it** (my call). It existed to tie location rows
  to an org-wide form; with the form at the location, the organization is reached through the
  location, as `targets` already does. Code that filtered or filled by organization on these tables
  filters by location instead.

All other columns stay: days, times, the completion window, `archived_at`, the self-describing
snapshot columns on occurrences and records.

## API

Everything about checks lives under the location. There is no org-wide check endpoint.

- `GET /locations/:locationId/checks` — the location's active checks, each with its latest version
  and its schedules. Replaces `GET /forms` and the schedules list at
  `GET /locations/:locationId/task-templates`, so the web stops joining two lists.
- `GET /locations/:locationId/checks/{checkId}` — replaces `GET /forms/{formId}`.
- `POST /locations/:locationId/checks`, `PUT /locations/:locationId/checks/{checkId}` — as today.
- `DELETE /locations/:locationId/checks/{checkId}` — replaces `DELETE /forms/{formId}`.
- `POST /locations/:locationId/today/checks/{checkId}/records` — logging a when-needed check;
  replaces `/today/forms/{formId}/records`.
- **Removed** (decided): `POST /forms`, `PATCH /forms/{formId}`, `POST /forms/{formId}/versions`,
  and the create, update and delete routes for a single schedule under
  `/locations/:locationId/task-templates`. The web never calls them. The check save is the only way
  to create or change a check, its version or its schedules; service code that only those routes
  reached goes with them. Integration specs that set up data through these routes are rewritten to
  go through the check save.

A check from another location answers 404, the same as one that does not exist.

Payload fields follow the tables: `formId` → `checkId`, `formVersionId` → `checkVersionId`,
`taskTemplateId` → `checkScheduleId`, and the `form` key of the check response becomes `check`.
Error codes: `FORM_NAME_EXISTS`, `FORM_ON_DEMAND`, `FORM_APPLIES_TO_IN_USE`, `FORM_VERSION_CHANGED`
→ `CHECK_*`; `TASK_RECORD_ALREADY_EXISTS` → `CHECK_RECORD_ALREADY_EXISTS`.

## Naming

- **"Form" survives with one meaning: the questions.** `FormDefinition`, `FormField`, field types,
  `evaluateAnswers` / `form-answers`, and `FORM_FIELD_PARAMETER_CHANGED` keep their names. A check
  has schedules and a form; the form is what a check version stores.
- **API modules:** `forms` folds into `checks`; `task-templates` → `check-schedules`;
  `task-occurrences` → `check-occurrences`; `task-records` → `check-records`. `records` (reading)
  and `today` keep their names.
- **Shared package:** `form.ts` splits by meaning (the questions stay "form", the check row moves to
  `check.ts`); `task-template.ts`, `task-occurrence.ts`, `task-record.ts` and their exported types
  and constants are renamed to match; the starter library becomes a check library. The explicit
  barrel in `packages/shared/src/index.ts` is updated by hand.
- **Web:** the `forms` and `task-templates` feature folders fold into `features/checks` (the builder
  already imports from both). Query keys `forms` / `taskTemplates` / `allTaskTemplates` become
  location-scoped `checks` keys. The route param `checks/[formId]` becomes `[checkId]`. The redirect
  pages `/dashboard/forms`, `/dashboard/forms/[formId]` and `/dashboard/task-templates` are deleted
  (my call: nothing links to them and there are no users with bookmarks).
- **Messages:** the `FormsPage`, `Forms` and `TasksPage` groups move under the checks groups, in
  both `en.json` and `bg.json`, keeping key parity. Strings about other locations are removed; the
  two confirmations are reworded without "at every location".
- **Also renamed:** the seed script and its catalog, integration fixtures and specs, e2e specs and
  test ids, and the wording in `CLAUDE.md`.

## Migrations

Follow `apps/api/drizzle/README.md`; nothing is written by hand.

1. Change the TypeScript schema to the new shape and names.
2. Delete every `.sql` file and every `meta/*_snapshot.json`, reset `meta/_journal.json` to an
   empty `entries` array, run `db:generate --name=baseline`.
3. Confirm a second `db:generate` reports no schema changes.
4. Add a dated entry to the README's history: the chain was reset for location-owned checks and
   the rename, no data kept.
5. Local Docker database: drop, recreate, `db:migrate`, then `db:restore --seed`. Check the
   effective database URL first (`.env.local` wins over `.env`).
6. The hosted database is recreated empty by Simeon, later. **It must happen before this merges to
   `main`**: `migrate.yml` runs on push to `main` and the old ledger does not match the new
   baseline.

## Risks

- **Size.** About 200 files carry the old names (roughly 54 API, 14 integration, 99 web, 15 shared,
  15 e2e). The rename is mechanical but it buries the ownership changes in review; the ownership
  changes should be separate commits from the rename.
- **Test rewrites.** Removing the unused routes means the integration coverage for occurrences,
  schedule ownership and archiving, and version publishing is re-pointed at the check save. That is
  real work on top of the rename, not a search and replace.
- **Open branches.** `feat/staff-forms` is being abandoned and deleted, so staff checks are out of
  scope: no staff value for `applies_to`, no record subject. Any other unmerged branch that touches
  forms, tasks or checks will conflict heavily and should land first.
- **e2e specs** for records have never run green; they are renamed along but not a signal here.

## Testing

- Unit suites follow their code through the rename and stay green.
- Schema test: the new composite keys exist on the seven location-carrying tables, and no table in
  the list above has `organization_id`.
- Integration, new, each failing before the change for the stated reason:
  - a check created at location A is absent from B's list and answers 404 from B;
  - the same name is accepted at two locations and refused twice at one;
  - a when-needed check at A is not on B's Today, and logging it from B is refused;
  - deleting or editing a check at A leaves B's check, schedules and upcoming occurrences untouched;
  - the database refuses a record at B that references a check version at A.
- Web: checks list and builder tests updated; the location switch serves the new location's checks.
- `pnpm lint`, `pnpm typecheck`, `pnpm turbo test`, `test:discovery`, `test:integration` and
  `db:check` all pass; message key parity holds.

## Left to the builder

- Exact names of types, functions, files and constraints, following the rules above.
- How the checks module is split internally (routes, service, repository, mapper per the layering).
- The order of work inside the change, as long as ownership and rename are separate commits.
