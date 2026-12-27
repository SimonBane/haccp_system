# Reminders — design

Items marked **(my call)** were proposed by Claude and not discussed; everything else was asked for
or agreed.

## Intent

Things get missed when someone has to remember to open the app. Reminders let an admin say "remind
everyone 10 minutes before this check and 30 minutes after it". Deliveries (product expiry) and
employee documents (such as a health book) will later need the same thing, so the storage has to
take new modules without being reshaped.

This phase covers setting check reminders up and storing them. Sending them is the next phase.

## Goals

- A check can have several reminders, each before, at or after its check times.
- One storage model that a new module joins by adding a link to it.
- Room for recipients and standalone reminders later, without rewriting stored reminders.

## Non-goals

- Sending, notifications, a sent log, push or email. "The sending phase" below only records what
  the model has to make possible.
- Standalone reminders ("remind me of X at this time"). Considered and dropped: not needed now.
- Choosing recipients. Every reminder is for everyone with access to the check's location.
- Reminders per item of a check, or per check time.
- Reminders on checks logged only when needed, or on checks with no schedule: they have no time.
- Day-based timing ("30 days before"). It arrives with the first module that uses it.

## Anti-goals

- The completion window influencing a reminder in any way. A reminder may fall before the check
  opens or after its deadline.
- A reminder that points at something that doesn't exist, or at another organization's or
  location's data. The database must refuse it, not only the API.
- A stored list of upcoming sends that has to be kept in step with check edits.

## Approaches

1. **One reminders table with real links.** Picked. Each module adds a foreign key column. Timing,
   recipients and sending exist once, and the database guarantees every link. Cost: a small
   migration per module.
2. **One table with a generic link** (`subject_type` + `subject_id`). No migration per module, but
   the database can't check the link, so reminders can outlive their subject or cross tenants.
3. **A table per module.** Simple, strict tables, but timing, recipients and sending are repeated
   for every module.

## Data model

### `reminders`

| Column | Notes |
| --- | --- |
| `id` | uuid |
| `organization_id` | the tenant pin for every kind of reminder |
| `location_id` | the check's location |
| `check_id` | the link |
| `offset_minutes` | negative before, 0 at, positive after; −1440 to 1440 |
| `created_at` | as elsewhere; the sending phase reads it |

Every column is required. Rows are only ever inserted and deleted, so there is no `updated_at`.

Rules the database enforces:

- Composite keys: `(location_id, organization_id)` → `locations` and `(check_id, location_id)` →
  `checks`, the second cascading on delete.
- `(check_id, offset_minutes)` is unique: a check can't have the same reminder twice.
- The offset range.
- Row-level security is enabled, as on every table.

`organization_id` is implied by the check's location today and is stored anyway. Employee documents
and standalone reminders have no location, and adding a required column once there is data needs a
backfill, which generated migrations don't do.

The table is named for reminders in general, not for checks, because later kinds share it.

**Who gets one:** active members with access to the location, meaning the organization's admins plus
employees assigned to that location. It is worked out when a reminder is sent and never stored.

### How it grows

| Later need | Change |
| --- | --- |
| Choose a list of people | An `audience` column defaulting to `everyone`, and a `reminder_recipients` table of memberships. |
| Choose a role | Another `audience` value and a column for the role. |
| Remind before a document expires | A link column, plus days before and a time of day. |
| One rule for every document of a kind | The link column points at the kind. A check reminder already works this way: set once, sent for every check time. |
| Standalone reminders | Columns for the owner, text, date and time, plus their own page and API. |

In every row, stored check reminders stay as they are. Two things to hold to when that happens:

- `check_id`, `location_id` and `offset_minutes` become optional once a second kind arrives. A
  database rule must then require, per kind, exactly the columns that kind needs. The location rule
  matters most: Postgres skips a composite key when any of its columns is null.
- The audience must be explicit, never "no recipient rows means everyone". Otherwise a reminder
  whose last recipient leaves would suddenly reach everybody.

## Behaviour

- Reminders belong to the check and apply to every time it is scheduled for. If it ever has several
  schedules, they all share its reminders.
- At most 5 per check **(my call)**.
- They are part of the check's save, in the same transaction, and are covered by the existing
  "someone else changed this check" guard.
- A save changes only what differs: offsets no longer listed are deleted, new ones inserted, and
  kept ones left untouched with their id and `created_at`. The sending phase relies on this.
- A check left without a schedule, or switched to "when needed", loses its reminders. Deleting a
  check only archives it, so that same transaction must delete its reminders itself. The database
  cascade covers only real deletions: a deleted location and the demo-data reset.
- Changing reminders alone doesn't publish a new check version or touch upcoming checks.
- Duplicating a check copies neither its schedule nor its reminders; it copies no schedule today.

### In the check editor

A "Reminders" group in the When panel, under the check times, shown only for a scheduled check:

```
Times
[09:00 ×] [15:00 ×] [+ Add time]

Reminders                                          Up to 5
For everyone, unless it's already done
[10 min before ×] [30 min after ×] [+ Add reminder]
```

"Add reminder" opens a menu; picking an option adds it, so there is never a half-filled reminder.
Options already used are left out, and nothing is preselected. The options, as decided:

- **Before:** 1 h, 30 min, 10 min, 5 min
- **At the check time**
- **After:** 5 min, 10 min, 30 min, 1 h

They are shown in time order. The stored value can be any minute in range, so a saved value outside
this list is shown too. Adding or removing one counts as an unsaved change.

## API

No new routes. The existing check routes (admin only) change:

- The check response gains `reminders: [{ offsetMinutes }]`, sorted by offset. Objects, not bare
  numbers, so recipients can be added to each later.
- Create takes the same field, empty by default.
- Update takes it optionally. **Left out means unchanged**, so a browser tab opened before the
  release can't wipe reminders. An empty list removes them all.
- Reminders sent with no schedules are rejected as a validation error. When the field is left out
  and the save leaves no schedules, the stored reminders are removed.

## The sending phase

Not built now. The model is shaped so that this works:

- A job runs every minute. The app's only timed job today runs once a day.
- Each kind has one query that answers "which of my moments are due", for example check times joined
  to the check's reminders. A new module adds its link column and its query; recipients, the sent
  log and delivery are shared.
- A check's ten items at 09:00 are ten stored to-dos and one reminder. The sender groups them by
  check, date and time.
- The moment comes from the occurrence's date, clock time and the organization's time zone, never
  from its opening or deadline. No new column is needed to store it. If the query needs an index,
  an exact-moment column can be added to occurrences then.
- It is skipped when every item in that slot has a record that isn't voided.
- It is skipped when the moment is earlier than the reminder's `created_at`, so adding "10 min
  before" at 09:10 doesn't fire for 09:00.
- A sent log prevents repeats, keyed by the reminder plus the check date and time. It must not be
  keyed by occurrence id: an edit that changes what an occurrence copies replaces it with a new row.
- The query counts only times still in the check's schedule. Moving today's 15:00 check to 16:00 at
  noon keeps the already-open 15:00 occurrence, which would otherwise be reminded too.
- Removed memberships are skipped: removing an employee only marks the membership as removed.

## Release

Until sending exists, a saved reminder does nothing, and merging to `main` deploys. So this ships as
two pull requests **(my call)**:

1. Database, shared schemas and API. Invisible to users.
2. The check editor group. Built now, but left unmerged until sending works.

## Testing

- **Database constraints:** each rule above refused with a real insert, including a reminder
  pointing at another location's check and one naming another organization.
- **Integration:** reminders saved on create; added, removed and kept on update with kept ids
  unchanged; left-out field changes nothing; removed when the schedule goes, when switched to "when
  needed" and when the check is deleted; rejected without a schedule; no new version and no
  occurrence changes from a reminders-only save; the concurrent-edit guard covers them.
- **Unit:** shared schemas (range, duplicates, limit), offset sorting and labels, the editor's draft
  and dirty state.

## Left to the builder

- File layout inside the existing module conventions, index choice, wording in both languages.
- A schema test for the table's keys. It needs its own assertion: the existing check-table test
  requires that there is no `organization_id`, and `reminders` has one.
- A short Reminders entry in `CLAUDE.md`.
