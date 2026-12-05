# Staff hygiene checks — design

## Intent

Meat shops keep a paper "Контролна карта за проверка на личната хигиена и здравето на персонала":
one card per employee per month, a row per working day (work clothing, personal hygiene, health,
jewellery, corrective action, result, signature). One person — the manager or food technologist —
walks round and fills it in for whoever is at work that day.

Today the app can only fake this: the seeded hygiene form is a whole-location, on-demand form with
a free-text "Служител" field, so the name is typed every time and nothing ties a month of checks
to one person. Most staff will never open the app; a few (managers, technologists) will.

We want the checker to open Today, see the people who work at this location, and record each one
in a tap or two — and an inspector to get the same per-employee monthly card out of Records.

## Goals

- **One employee list.** Staff with and without app access live in the same Employees page. Email
  is needed only to give someone access.
- **Forms about people.** A form applies to an item, the whole location, or **staff**.
- **A roster on Today.** A staff check — scheduled, or logged on demand whenever the business
  likes — opens the location's people; each person saved is their own record. Someone left untouched has no row that day, exactly like the paper.
- **Per-employee journal.** Records and the printed journal show a staff form person by person:
  one block per employee for the period.
- **Employee documents with an expiry.** Health booklet and hygiene training to start, with
  "expiring soon / expired" shown to admins.

## Non-goals (this phase)

- Attendance, shifts, or an explicit "absent" mark.
- Departments, or one checker per department.
- Email or push reminders for expiring documents; file uploads/scans of documents.
- Employee signature per row, or any electronic sign-off (the journal's existing blank
  "Checked by" line covers the wet signature).
- Start/leave dates on employees: removing an employee already archives them, and records keep
  the name they were taken under. *(My call — earlier I floated these; nothing would use them.)*
- Return-to-work after illness, visitor health declarations, training matrix. Plausible later.

## Anti-goals

- A check that shows as missed or overdue because someone was simply not at work.
- Employee details leaking past what a check needs: the roster carries name and position only
  (no email), and documents are admin-only.
- A second, parallel "people" table that has to be kept in sync with employees.
- Typing a name that the app already knows.

## Constraints

- A record must describe itself: it snapshots the person's name, as it snapshots an item's.
- Judging stays in the shared `evaluateAnswers`; staff forms get no judging of their own.
- "Today", "expiring" and "expired" take the organisation's `timeZone` explicitly.
- `users.email` is unique **globally**, not per tenant — one more reason staff without access
  must not need one.
- Daily health answers ("болен", "кожни наранявания") are health data about a named person
  (GDPR special category). The legal basis is the food-safety obligation, same as the paper card.
  **Decided:** on Today they are visible to every app user at the location, like any other check
  — only a handful of trusted people have access. Records stays admin-only.
- Every schema change here is additive (nullable columns, a wider check, a new table), so no
  hosted-database reset is needed.
- `feat/journal-norm-under-title` has uncommitted work in `records-report/`, `records/lib/` and
  the seed. PR 2 starts from `main` after that lands.

## Approaches

How a "daily staff check" is modelled:

- **A. One daily check, a record per person — chosen.** The task schedules like a whole-location
  form (one occurrence per slot, no person on it). The roster is read live; each saved person is a
  record linked to that occurrence. Done once anyone is saved; overdue only if nobody was. New
  hires appear the same day, leavers drop off, nothing to regenerate. Cost: "one record per
  occurrence" becomes "one per occurrence and person", and Today gains a roster case.
- **B. One check per person per day.** Reuses per-item occurrences and the folded card nearly
  unchanged, but every absent person leaves an open, then overdue, check — clearing it needs the
  "absent" mark we decided against, and roster changes need occurrences reconciled.
- **C. Unscheduled, log any time.** Reuses on-demand entries; smallest build. But Today never says
  the check is still to do, and picking people one at a time is slow for ten of them.

Also rejected: people as a fourth target `kind` (targets belong to one location and carry limits
and areas; people span locations and have accounts and documents), and one record per day holding
every person (breaks the per-person journal and per-person deviations).

Decided in conversation: **blank = absent** (no attendance concept), approach **A**.

## Design

Three PRs, in order. 2 and 3 both need 1; 3 does not need 2.

### PR 1 — Employees without app access

- `users.email` becomes nullable. The existing unique index on `lower(email)` already ignores
  nulls.
- `organization_memberships.position` — optional free text ("Месар", "Продавач").
- Membership `status` keeps its stored values. `draft` now simply means "no app access"; only the
  label changes. No data migration.
- **Add employee** asks for first name, last name, position, locations. A "Give app access" switch
  reveals email and role and sends the invitation — the same flow as today's "invite now".
- **Give access later:** the invite action on someone without an email asks for the email first.
  If that email already belongs to a `users` row (they work for another business on the app), the
  membership is repointed to that user and the placeholder user dropped — the membership id, and
  so the person's records and journal, do not change. If that user already has a membership here,
  removed or not, it is refused with a clear message. *(My call.)*
- The table shows an **App access** column — None / Invited / Active — in place of status.
- Staff without access are stored with role `org:employee`; the role is not shown for them.
- Non-admins still need at least one location (existing rule) — that is what puts them on a
  roster.
- Remove stays a soft delete.

### PR 2 — Staff forms, Today roster, records and journal

**Forms and tasks**
- `FORM_APPLIES_TO.STAFF = "staff"` in shared; the `forms_applies_to_valid` check widens.
- A staff form's task picks no items (`checkTemplateTargets` treats it like `location`).
- **Decided:** a staff form can be scheduled, `onDemand`, or both — the same switch every form
  has. The business chooses; see "On demand" below.
- Occurrences are generated exactly as for a whole-location form. The occurrence table does not
  change.
- Measurement fields are allowed and use the form's own limits, as on a whole-location form.

**Records**
- `task_records.subject_membership_id` + `subject_name`, both null or both set; a composite key
  pins the membership to the record's organisation.
- `task_records_occurrence_id_unique` becomes unique on `(occurrence_id, subject_membership_id)`
  with nulls not distinct, **only where `occurrence_id` is not null**: a scheduled check keeps one
  record per occurrence, a staff check gets one per person, and on-demand entries (no occurrence,
  no subject) stay unconstrained as they are today.
- Saving against a staff occurrence requires a subject who is on that location's roster; any other
  form refuses one. The rule is one shared function, used by web and API alike. `subject_name` is
  "First Last" at the time of saving.
- A second save for the same person and occurrence is a conflict, like a second record on any
  occurrence today.

**Roster**
- `GET /locations/:locationId/staff` — location-scoped, any member of that location. Returns
  membership id, name and position, nothing else. People: non-removed memberships assigned to the
  location, plus admins (who have all locations). Alphabetical.
- Admins are on every location's roster. *(My call: with blank = absent an extra name costs
  nothing; an "exclude from staff checks" switch can come if it annoys.)*

**Today**
- A staff occurrence is `completed` once it has at least one active record; otherwise `upcoming` /
  `pending` / `overdue` exactly as now.
- Its item carries the list of people checked (record id, person, result, values, corrective,
  recorded by/at).
- The card follows the existing folded-items card (`ItemChecks`): one row per person, in the
  roster's order, plus anyone already recorded on that occurrence who has since left the roster.

  ```
  Staff hygiene · 08:00                          3 checked
    Иван Петров · Месар              ✓ OK
    Мария Георгиева · Продавач       ! Skin wound → corrective action
    Георги Димитров · Месар          ✓ OK
    Петър Стоянов · Месар            [All OK]  [Open]
    Елена Колева · Продавач          [All OK]  [Open]
  ```

- **All OK** saves a passing record in one tap. It is offered only when a passing answer can be
  derived without guessing: every required field is a checkbox, or a single choice with exactly
  one non-failing option, and there are no other required fields. One shared helper decides this
  and builds the answers; otherwise the row only opens the form.
- **Open** shows the normal check form, with the corrective prompt on a fail.
- A saved row is corrected or voided the way any record is today.

**On demand**
- "Log entry" on Today lists an on-demand staff form like any other. Picking it opens the same
  roster, where a per-item form would ask for the item.
- Each person saved is an on-demand record with a subject and no occurrence. Nothing is ever
  pending or overdue.
- The roster marks people already logged for that form on the day being logged, with their
  result. Logging someone again is allowed, as any on-demand entry can repeat.
- The day's on-demand staff entries for a form fold into one Today card ("Staff hygiene · 3
  checked"), in the scheduled card's layout.
- A form that is both scheduled and on-demand behaves as any such form does today: the scheduled
  card and the logged entries are independent.

**Records and journal**
- Records rows for a staff form show the person where an item's name would be.
- **Decided:** the printed journal stays one per form for the chosen period; each employee is a
  titled block inside it, the way each item is today, sharing pages and the one "Checked by"
  line. The print dialog lists people to tick, as it lists items. Journal shape (grid / checklist
  / entry log) is still picked from the form.

**Seed**
- The demo hygiene form becomes a staff form without the "Служител" field, scheduled daily, with a
  handful of staff who have no app access.

### PR 3 — Employee documents

- Catalog in shared, like `MEASUREMENT_PARAMETERS` (ids never change):
  `health_booklet` (Здравна книжка) and `hygiene_training` (Обучение по хигиена), each with a
  default validity of 12 months. A new type is a catalog entry, not a migration.
- Table `employee_documents`: membership, organisation, `type`, `issued_on` (optional),
  `valid_until` (required), `note` (optional), created at/by.
- A renewal is a new row; the row with the latest `valid_until` per type is the current one, so
  history is kept.
- Shared pure function: status of a document on a given day in the organisation's time zone —
  `valid`, `expiring` (30 days or less), `expired`.
- A person with no document on file has no status: no badge, not counted on Today. Admins and
  outside consultants are on the list too and need none. *(My call; "missing" can become a status
  once shops ask for it.)*
- Admin-only API under the employee. The employee's edit view gets a **Documents** section: add
  (picking `issued_on` pre-fills `valid_until` from the type's default), delete a mistaken row.
- The Employees table shows the worst status across a person's current documents as a badge.
- Today shows admins one quiet line when anything is expiring or expired — "2 employee documents
  need attention" — linking to Employees. Nothing for non-admins.

## Domain notes (to confirm with the food technologist)

- Health booklets: Наредба № 15 от 2006 г. requires a medical check before starting and periodic
  checks after; the app stores only the date the next one is due.
- Hygiene training: Regulation (EC) 852/2004, Annex II, Chapter XII requires food handlers to be
  trained; yearly refreshers are the common practice auditors expect, hence the 12-month default.
- Which fields a shop's hygiene card has is data, not code: the paper's columns map onto choice
  fields with failing options plus the form's corrective settings.

## Tests

Each PR ships its own, at the layer of the claim:

- **Shared (unit):** the widened `checkTemplateTargets`; the subject rule; the "All OK" helper
  (derivable and not); document status around the 30-day and expiry boundaries in a non-UTC zone.
- **API (integration, existing harness):** creating and later inviting an employee with no email;
  two no-email employees in one tenant and across tenants; roster scoping (member of another
  location refused, removed employee absent, admin present); two people recorded on one
  occurrence; the same person twice is a conflict; a subject on a non-staff form is refused;
  an on-demand staff entry needs a subject and may repeat for the same person;
  Today status with zero and one record; documents are admin-only and tenant-isolated.
- **Web (unit):** access-column presentation; roster row states; journal grouping by person.
- Both `messages/en.json` and `messages/bg.json` for every new string.

## Left to the builder

- Exact response shapes (Today's people list, the roster, documents) and query keys.
- Whether the subject key on records references memberships directly or through a composite key,
  and index choices — following the existing tenant-pinning pattern.
- How the records "excluded item" pairs and `roomKey` paging extend to a person.
- Migration splitting (drizzle-kit orders a foreign key before the unique it needs).
- Whether "All OK" and "Open" are two buttons or a tap and a long-press; copy for both locales.
- Where provisioning and any other code assumes a non-null email, and tightening it.
