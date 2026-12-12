# Checks builder: "What it checks" and "When" on the canvas — design

## Intent

Forms and tasks were merged into one Checks page, but scheduling a check is still three levels
deep: a **Schedule** tab, a list of schedules, and a full-page three-step editor that replaces the
builder. The equipment list is buried inside each schedule. It is hard to work with and it is more
than anyone has asked for.

For now a check gets **one item list and one schedule per location**, edited on the same canvas as
its fields. An admin should be able to read a check top to bottom — what is filled in, what happens
on a fail, what it covers, when it is done — and change any of it in one place.

Mockup (clickable, v3): `.superpowers/brainstorm/59678-1797082217/content/checks-builder-v3.html`.

## Goals

- **No Schedule tab.** The builder is **Build | Preview**.
- **Two new canvas cards**, "What it checks" and "When", under a "Where and when" divider, after
  "If a check fails". Each is edited in the side panel (desktop) or a bottom sheet (phone), exactly
  like Details and Corrective action today.
- **The item list belongs to the check**, not to a schedule, as far as the admin can see.
- **Nothing is chosen for the admin.** On a new check neither "What it checks" nor "When" has an
  option selected, and corrective action is off.
- **No wizard.** The starter-template step stays; the canvas order is the walkthrough, and Publish
  points at whatever is unfinished.

## Non-goals

- Any API, schema or migration change. The save endpoint keeps accepting a list of schedules.
- A UI for several schedules per check. Different frequencies for different items (floors daily,
  walls weekly) are two checks, made with **Duplicate**, and so two journals. Agreed.
- Changing the checks list, the day plan, Today, records or journals.
- Deciding whether forms should stay org-wide.
- Carrying the schedule or items over when a check is duplicated.

## Anti-goals

- A save that silently drops a schedule or an item list the admin cannot see.
- Explanatory info boxes under a choice whose own description already says it.
- Options preselected on a new check.

## Constraints

- A check (form) is **org-wide**; its items and schedule are **per location**. The page shows and
  saves the active location's only, as it does today.
- Items are stored on the schedule (`task_template_targets`). A check with no schedule at a
  location therefore has nowhere to keep an item list.
- "When needed" (`onDemand`) is org-wide and excludes schedules everywhere. Staff pick the item at
  log time, so such a check has no item list.
- `PUT /locations/:locationId/checks/:formId` leaves the location with exactly the schedules sent;
  any left out are stopped. `base` must still list every schedule the draft was opened with.
- Dead code fails CI (knip), and `messages/en.json` and `messages/bg.json` must stay at key parity.

## Approaches

- **A. Two canvas cards, edited in the side panel — chosen.** Follows the pattern the page already
  has, and reuses the item picker, selected-items list, day/time and window controls. Cost: the
  item list must fit a narrow panel; its mobile layout already does.
- **B. Edit inline on the canvas.** Everything visible without a click, but the canvas gets long
  and these two cards would behave unlike every other card.
- **C. Keep a second tab, flattened to one form.** Cheapest, but keeps the split that prompted
  this.

## The design

### Canvas

Order: Details · fields · Add field · *If a check fails* · Corrective action · *Where and when* ·
What it checks · When.

- **Details** loses "per item / whole location"; it is name and category only. The Details card
  stops showing it.
- **What it checks** card summary: "Choose what this check covers" (undecided) · "The whole
  location" · "3 items · Fridge 1, Fridge 2, Display case" · "Add the items this check covers"
  (items chosen as the kind, none picked) · "Any item · staff choose when they log it" (per item
  and when needed).
- **When** card summary: "Choose when it's done" (new check, undecided) · "When needed" ·
  "Mon–Sat · 08:00, 16:00" with a "6 a day" chip · "Add days and times" (schedule chosen,
  incomplete) · "Not scheduled at {location}" (published check with no schedule here).

### What it checks panel

1. A two-option choice, in this order: **The whole location**, then **Specific equipment or
   areas**. Same card-style toggle as today's "applies to", same hints.
2. Only for "Specific equipment or areas": "Items at {location}" — the existing selected-items
   list (grouped by room, each row with the range it is judged by, remove button) and **Add
   items**, which opens the existing picker (popover on desktop, sheet on phone, including
   creating a new item inline).
3. "The whole location" shows nothing below the choice.
4. Per item **and** when needed: the list is replaced by one muted line, "Logged when needed, so
   staff choose the item each time." *(My call: without it the panel looks broken.)*

### When panel

1. A two-option choice, in this order: **When needed**, then **On a schedule**.
2. "When needed" shows nothing below the choice.
3. "On a schedule" shows:
   - **Days**: the existing presets and weekday toggles. Choosing "On a schedule" starts with
     every day selected, as the schedule editor does today.
   - **Times**: the existing times picker.
   - **Completion window**: a switch, off by default; when on, the existing window choices. The
     separate "off" note is not shown — the switch's own line says it. *(My call.)*
   - A footer: "6 checks a day at {location}", and, on a published check, a quiet **Remove
     schedule** link whenever "On a schedule" is chosen here, saved or not, so the choice can
     always be undone.
4. **Remove schedule** means "this check is not done at this location": it clears the days, times
   and this location's item list, with the existing Undo toast. The card then reads "Not scheduled
   at {location}" and neither option is selected. *(My call; it exists because a check is shared
   across locations.)*

Dropped from the UI: the schedule list, add/duplicate/delete schedule, the full-page schedule
editor with its numbered steps, and its day-strip preview column.

### Draft model (web only)

The draft holds, for the active location: what it checks (`""` | whole location | per item), when
(`""` | when needed | on a schedule), an item list, and one schedule's days, times and window.

- **Loading.** When = "when needed" if the form is on demand; "on a schedule" if the location has
  a schedule; otherwise undecided. Items and days/times come from that schedule.
- **More than one schedule at this location** (only from checks made by hand in the old UI; the
  demo seed gives every check one): the draft takes the earliest created (the API already returns
  them in that order). The others are never carried along hidden. The first save asks once, with
  the existing confirm dialog: "Saving stops N other schedules of this check at {location}."
  Cancel leaves everything as it was. Until then the day plan still lists them, and its edit link
  opens the check on the When card, which shows the kept one. *(My call — check this one.)*
- **Saving.** Sends one schedule when "on a schedule" (its `id` when it already exists, targets =
  the item list for a per-item check, none for a whole-location check), otherwise an empty list.
  `base` is unchanged: every schedule the draft was opened with.
- The existing rules stay: one draft, one save; a version is published only when fields change;
  going "when needed" on a published check confirms that schedules stop everywhere; a draft that
  holds another location's unsaved items/schedule blocks saving until saved or discarded (that
  notice moves from the old tab into the two panels).

### Choices that reach other locations

Both stay as they behave today, with no lock and no extra dialog. *(My calls.)*

- **Switching what it checks** on a check that is scheduled at another location is refused by the
  API (`FORM_APPLIES_TO_IN_USE`). The error shows after Save, as now.
- **"When needed" → "On a schedule"** on a published check ends logging-when-needed at every
  location. It saves without a confirm, as now. Only the other direction confirms.

### What blocks a save

| State | Blocks |
| --- | --- |
| "What it checks" undecided | always |
| "When" undecided | a first publish; and a published check that has items chosen here |
| On a schedule, no days or no times | always |
| On a schedule, per item, no items | always |
| When needed | nothing more |

So a published check may be saved with no schedule and no items at a location: it is simply not
used there. Unfinished cards get the destructive ring, and the "N to finish" link by the submit
button selects the first one. The publish dialog's "set a schedule" follow-up goes away, because a
first publish can no longer happen without "When".

### New checks

- **Blank**: nothing selected in either card, corrective action **off**.
- **From a starter**: corrective action **off**; "When" undecided. The starter's kind (per item or
  whole location) stays selected, because it is part of the template like its category and
  fields. *(My call — say if a starter should leave this open too.)*
- **Duplicate**: keeps the source's kind and corrective settings; "When" undecided, no items.
- Corrective answers are still seeded from the category, so switching it on shows the usual ones.

### Links

`?tab=schedule` and the day plan's "edit this schedule" link open the check on Build with the
When card selected.

## Left to the builder

- Component and file layout, the query-param name for "open on the When card", and how much of
  the old schedule editor's code is reshaped versus replaced. Remove what becomes unused.
- How an API error tied to the schedule is shown: flag the When card, or What it checks when the
  error is about an item.
- Exact wording in Bulgarian, following the English in the mockup.
- Phone layout details, following the Details and Corrective sheets.

## Testing

- Unit: loading a draft from a form plus its schedules (none, one, several, on demand); the
  blocking rules in the table; the save payload for each "when"; new-check defaults (blank,
  starter, duplicate).
- The integration suite is untouched: no API change.
- `e2e/tests/tasks/schedule-builder.spec.ts` is rewritten for the new flow. It cannot be run
  locally without the seeded Clerk users, so say so in the PR.
- A browser walkthrough of: a new blank check to first publish; an existing check edited; "when
  needed" and back; Remove schedule and Undo; a phone width.
