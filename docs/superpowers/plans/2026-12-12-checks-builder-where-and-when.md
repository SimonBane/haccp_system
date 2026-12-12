# Checks Builder "Where and When" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the check builder's Schedule tab with two canvas cards, "What it checks" and "When", so a check has one item list and one schedule per location, edited in the side panel.

**Architecture:** Web only. A new pure module, `check-plan.ts`, holds the active location's single-schedule draft (when, items, days, times, window), its blocking rules and its save payload. Two cards and two panels render it; `form-builder.tsx` swaps its schedule list, tab and full-page editor for them. The save endpoint, which still takes a list of schedules, is sent zero or one.

**Tech Stack:** Next.js 16 / React 19, TypeScript strict, Tailwind v4 + shadcn (`@/components/ui/*`), next-intl v4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-12-checks-builder-where-and-when-design.md`. Mockup: `.superpowers/brainstorm/59678-1797082217/content/checks-builder-v3.html` — open it; the copy and order in it are the spec's.

## Global Constraints

- Branch `feat/checks-where-and-when` from an up-to-date `main`; never commit on `main`. The spec and this plan are uncommitted on `main`: carry them onto the branch and commit them first (`docs(checks): design and plan for where-and-when cards`).
- Commits are Conventional Commits, authored by the user only: no `Co-Authored-By` trailer, no Claude attribution in the PR. Run the commit steps only once the user has agreed to commits for this execution.
- No change under `apps/api`, `packages/shared` or `supabase`. `PUT /locations/:locationId/checks/:formId` must still receive `base` listing **every** schedule the draft was opened with.
- Option order is fixed: **The whole location** before **Specific equipment or areas**; **When needed** before **On a schedule**. A new check has neither choice selected and corrective action **off**.
- No info box under "The whole location" or "When needed".
- Every user-facing string goes into **both** `apps/web/messages/en.json` and `apps/web/messages/bg.json`, at key parity. English copy below is exact; write the Bulgarian to match.
- Web UI composes `@/components/ui/*` only (no native interactive elements); dialogs and sheets stay mounted with `open` toggled.
- Types and schemas come from `@haccp/shared`; no barrel files; import through `@/`.
- Comments: one short line, only for a non-obvious why.
- Never run repo-wide `pnpm format`; format the files you touched (`pnpm exec prettier --write <files>`).
- Consult Context7 before using a Base UI / next-intl API you have not already seen in the file you are editing.
- Run one web test file with `pnpm --filter @haccp/web exec vitest run <path>`; all with `pnpm --filter @haccp/web test`. Typecheck and lint with `pnpm turbo typecheck lint --filter=@haccp/web`.

## Review Focus

1. **An item in the draft was deleted on the Equipment page** — it is not sent, not counted, and a schedule left with no live item blocks the save. (Task 1)
2. **The admin switches kind to "The whole location" after choosing items** — the save sends no targets; switching back shows the items again. (Task 1)
3. **A check with several schedules at this location** — the oldest is edited, `base` still lists all of them, and the save is confirmed once before the others stop. (Tasks 1, 5)
4. **The active location changes while the draft has unsaved items or times** — the draft is held for its own location, never saved against the new one. (Tasks 1, 5)
5. **An old bookmark or the day plan link** (`?tab=schedule`, `?tab=schedule&schedule=<id>`) — opens Build with the When card selected, not a blank or broken tab. (Task 3)

---

## File map

| File | Change |
|---|---|
| `apps/web/src/features/checks/lib/check-plan.ts` (+ `.test.ts`) | **New.** The one-schedule draft: load, compare, blocking rules, save payload |
| `apps/web/src/features/checks/lib/paths.ts` (+ new `.test.ts`) | Card deep link; later drops the `schedule` tab |
| `apps/web/src/features/forms/lib/form-builder.ts` (+ `.test.ts`) | Corrective off by default, `starterBuilderState`; later drops `onDemand` |
| `apps/web/src/features/forms/components/create/form-create-view.tsx` | Uses `starterBuilderState` |
| `apps/web/src/features/checks/components/choice-cards.tsx` | **New.** Two card-style options, none selected allowed |
| `apps/web/src/features/checks/components/plan-cards.tsx` | **New.** `WhatCard`, `WhenCard` for the canvas |
| `apps/web/src/features/checks/components/what-panel.tsx` | **New.** Kind choice + item list + picker |
| `apps/web/src/features/checks/components/when-panel.tsx` | **New.** When choice + days, times, window, footer |
| `apps/web/src/features/forms/components/builder/form-builder.tsx` | Rewired: no Schedule tab, no editor; plan state, cards, panels, sheets |
| `apps/web/src/features/forms/components/builder/builder-inspector.tsx` | Selection kinds `what`, `when` |
| `apps/web/src/features/forms/components/builder/form-settings-fields.tsx`, `form-card.tsx` | Lose "filled in for" |
| `apps/web/src/features/forms/components/builder/publish-dialog.tsx` | Loses the "add a schedule" follow-up |
| `apps/web/src/app/[locale]/(dashboard)/dashboard/(admin)/checks/[formId]/page.tsx`, `features/checks/checks-manager.tsx` | Deep link |
| `apps/web/src/features/checks/components/check-schedule.tsx`, `checks/lib/schedule-drafts.ts` (+ test), `task-templates/components/builder/task-builder.tsx`, `builder-preview.tsx` | **Deleted** |
| `apps/web/messages/en.json`, `bg.json` | New `ChecksPage.plan.*`; dead keys removed |
| `e2e/tests/tasks/schedule-builder.spec.ts` → `e2e/tests/checks/where-and-when.spec.ts` | Rewritten |

---

### Task 1: The one-schedule draft

**Files:**
- Create: `apps/web/src/features/checks/lib/check-plan.ts`
- Test: `apps/web/src/features/checks/lib/check-plan.test.ts`

**Interfaces:**
- Consumes: `TaskDraft`, `emptyDraft`, `draftFromSchedule`, `scheduleFieldsOf` from `@/features/task-templates/lib/task-draft`; `CheckBase`, `CheckScheduleInput`, `FormAppliesTo`, `FORM_APPLIES_TO`, `TaskTemplateResponse` from `@haccp/shared`.
- Produces:

```ts
export type CheckWhen = "" | "scheduled" | "on_demand";
/** `draft.targets` is the check's item list at this location. */
export type CheckPlan = { when: CheckWhen; draft: TaskDraft };
export type PlanState = {
  locationId: string;
  saved: CheckPlan;
  draft: CheckPlan;
  /** The schedule a save updates; null adds one. */
  scheduleId: string | null;
  /** Every schedule the draft was opened with, kept or not. */
  base: CheckBase["schedules"];
  /** Schedules beyond the kept one; the next save stops them. */
  extraCount: number;
};
export type PlanIssues = {
  what?: "undecided" | "items";
  when?: "undecided" | "days" | "times";
};

export function loadPlan(locationId: string, onDemand: boolean, schedules: readonly TaskTemplateResponse[]): PlanState;
export function samePlan(a: CheckPlan, b: CheckPlan): boolean;
export function isHeld(state: PlanState, locationId: string): boolean;
export function stopsEverywhere(state: PlanState): boolean;
export function withoutSchedule(plan: CheckPlan): CheckPlan;
export function planIssues(plan: CheckPlan, appliesTo: FormAppliesTo | "", published: boolean, liveTargetIds: ReadonlySet<string>): PlanIssues;
export function hasPlanIssues(issues: PlanIssues): boolean;
export function planSchedules(state: PlanState, appliesTo: FormAppliesTo, liveTargetIds: ReadonlySet<string>): CheckScheduleInput[];
```

- [ ] **Step 1: Write the failing tests**

Reuse the `makeSchedule` fixture shape from `schedule-drafts.test.ts` (copy it; that file is deleted in Task 6). Ids below: `S1`/`S2` schedules, `T1`/`T2` targets.

```ts
describe("loadPlan", () => {
  it("is undecided with no schedule and not on demand", () => {
    const state = loadPlan("loc", false, []);
    expect(state.draft).toEqual({ when: "", draft: emptyDraft() });
    expect(state).toMatchObject({ scheduleId: null, base: [], extraCount: 0 });
    expect(state.draft).toBe(state.saved);
  });
  it("is when-needed for an on-demand form, whatever the schedules", () => {
    expect(loadPlan("loc", true, []).draft.when).toBe("on_demand");
  });
  it("loads the one schedule's items, days, times and window", () => {
    const state = loadPlan("loc", false, [makeSchedule({ id: S1, weekdays: ["monday"], scheduledTimes: ["16:00", "08:00"], targets: [{ targetId: T1, targetName: "Fridge" }], completionOpensBeforeMinutes: 30, completionDueAfterMinutes: 60 })]);
    expect(state.draft.when).toBe("scheduled");
    expect(state.draft.draft).toMatchObject({ targets: [{ targetId: T1 }], weekdays: ["monday"], times: ["08:00", "16:00"], windowOn: true, opensBefore: 30, dueAfter: 60 });
    expect(state.scheduleId).toBe(S1);
  });
  it("keeps the earliest of several, and still bases the save on all of them", () => {
    const later = makeSchedule({ id: S2, createdAt: "2026-02-01T00:00:00.000Z" });
    const earlier = makeSchedule({ id: S1, createdAt: "2026-01-01T00:00:00.000Z" });
    const state = loadPlan("loc", false, [later, earlier]);
    expect(state.scheduleId).toBe(S1);
    expect(state.extraCount).toBe(1);
    expect(state.base.map(({ id }) => id).sort()).toEqual([S1, S2]);
  });
});

describe("planIssues", () => {
  const live = new Set([T1]);
  const scheduled = (patch: Partial<TaskDraft> = {}): CheckPlan => ({ when: "scheduled", draft: { ...emptyDraft(), times: ["08:00"], targets: [{ targetId: T1 }], ...patch } });
  it("always needs a kind", () => {
    expect(planIssues(scheduled(), "", true, live).what).toBe("undecided");
  });
  it("needs a 'when' on a first publish, not on a published check left unused here", () => {
    const undecided: CheckPlan = { when: "", draft: emptyDraft() };
    expect(planIssues(undecided, "location", false, live).when).toBe("undecided");
    expect(planIssues(undecided, "per_item", true, live)).toEqual({});
  });
  it("needs a 'when' once a published per-item check has items here", () => {
    const withItems: CheckPlan = { when: "", draft: { ...emptyDraft(), targets: [{ targetId: T1 }] } };
    expect(planIssues(withItems, "per_item", true, live).when).toBe("undecided");
    expect(planIssues(withItems, "location", true, live)).toEqual({});
  });
  it("needs days and times on a schedule", () => {
    expect(planIssues(scheduled({ weekdays: [] }), "location", true, live).when).toBe("days");
    expect(planIssues(scheduled({ times: [] }), "location", true, live).when).toBe("times");
  });
  it("needs a live item on a scheduled per-item check", () => {
    expect(planIssues(scheduled({ targets: [] }), "per_item", true, live).what).toBe("items");
    expect(planIssues(scheduled({ targets: [{ targetId: T2 }] }), "per_item", true, live).what).toBe("items");
    expect(planIssues(scheduled({ targets: [] }), "location", true, live)).toEqual({});
  });
  it("asks nothing more of a when-needed check", () => {
    expect(planIssues({ when: "on_demand", draft: emptyDraft() }, "per_item", false, live)).toEqual({});
  });
});

describe("planSchedules", () => {
  const live = new Set([T1]);
  const state = (when: CheckWhen, patch: Partial<TaskDraft> = {}): PlanState => {
    const base = loadPlan("loc", false, [makeSchedule({ id: S1, targets: [{ targetId: T1, targetName: "Fridge" }, { targetId: T2, targetName: "Gone" }] })]);
    return { ...base, draft: { when, draft: { ...base.draft.draft, ...patch } } };
  };
  it("sends the kept schedule with its id and only live items", () => {
    expect(planSchedules(state("scheduled"), "per_item", live)).toEqual([expect.objectContaining({ id: S1, targets: [{ targetId: T1 }] })]);
  });
  it("sends no targets for a whole-location check, and keeps them in the draft", () => {
    const whole = state("scheduled");
    expect(planSchedules(whole, "location", live)[0].targets).toEqual([]);
    expect(whole.draft.draft.targets).toHaveLength(2);
  });
  it("sends a new schedule without an id", () => {
    const fresh: PlanState = { ...loadPlan("loc", false, []), draft: { when: "scheduled", draft: { ...emptyDraft(), times: ["08:00"] } } };
    expect(planSchedules(fresh, "location", live)[0]).not.toHaveProperty("id");
  });
  it("sends nothing when undecided or when needed", () => {
    expect(planSchedules(state(""), "per_item", live)).toEqual([]);
    expect(planSchedules(state("on_demand"), "per_item", live)).toEqual([]);
  });
});

describe("draft state", () => {
  it("withoutSchedule clears the schedule and the items", () => {
    expect(withoutSchedule({ when: "scheduled", draft: { ...emptyDraft(), times: ["08:00"], targets: [{ targetId: T1 }] } })).toEqual({ when: "", draft: emptyDraft() });
  });
  it("is held only for another location with unsaved changes", () => {
    const clean = loadPlan("a", false, []);
    const dirty = { ...clean, draft: { ...clean.draft, when: "scheduled" as const } };
    expect(isHeld(clean, "b")).toBe(false);
    expect(isHeld(dirty, "a")).toBe(false);
    expect(isHeld(dirty, "b")).toBe(true);
  });
  it("stops schedules everywhere only when a save would newly make it when-needed", () => {
    const saved = loadPlan("a", false, []);
    expect(stopsEverywhere({ ...saved, draft: { ...saved.draft, when: "on_demand" } })).toBe(true);
    expect(stopsEverywhere(loadPlan("a", true, []))).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @haccp/web exec vitest run src/features/checks/lib/check-plan.test.ts`
Expected: FAIL — cannot resolve `./check-plan`.

- [ ] **Step 3: Implement `check-plan.ts` with the signatures above**

`loadPlan` sorts by `createdAt` itself rather than trusting list order. `samePlan` compares by `JSON.stringify`, as `sameScheduleDrafts` did. `planSchedules` builds the fields with `scheduleFieldsOf({ ...draft, targets: liveOnly }, appliesTo)` so sorting and the window stay in one place. `planIssues` reports `what: "items"` only when `when === "scheduled"`; `when` reports `"days"` before `"times"`.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm --filter @haccp/web exec vitest run src/features/checks/lib/check-plan.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/checks/lib/check-plan.ts apps/web/src/features/checks/lib/check-plan.test.ts
git commit -m "feat(checks): model a check's single schedule per location"
```

---

### Task 2: New-check defaults

**Files:**
- Modify: `apps/web/src/features/forms/lib/form-builder.ts`, `apps/web/src/features/forms/components/create/form-create-view.tsx`
- Test: `apps/web/src/features/forms/lib/form-builder.test.ts`

**Interfaces:**
- Produces: `starterBuilderState(starter: StarterForm, separator: string, seedLabels: readonly string[]): BuilderState` in `form-builder.ts`.

- [ ] **Step 1: Write the failing tests** (add to `form-builder.test.ts`; fix any existing assertion that expects a blank form's corrective action to be on)

```ts
it("starts a blank check with nothing chosen and corrective action off", () => {
  const state = emptyBuilderState();
  expect(state.appliesTo).toBe("");
  expect(state.correctiveAction).toBe(CORRECTIVE_ACTION_MODE.OFF);
});

describe("starterBuilderState", () => {
  const starter = getStarterForms("en")[0];
  it("keeps the starter's kind, turns corrective action off, and seeds its answers", () => {
    const state = starterBuilderState(starter, ".", ["Adjusted", "Discarded"]);
    expect(state.appliesTo).toBe(starter.appliesTo);
    expect(state.correctiveAction).toBe(CORRECTIVE_ACTION_MODE.OFF);
    expect(state.corrective.answers.map((answer) => answer.label)).toEqual(["Adjusted", "Discarded"]);
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @haccp/web exec vitest run src/features/forms/lib/form-builder.test.ts`
Expected: FAIL — `starterBuilderState` is not exported; blank default is `required_on_fail`.

- [ ] **Step 3: Implement**

`emptyBuilderState()` returns `correctiveAction: CORRECTIVE_ACTION_MODE.OFF`. `starterBuilderState` is `seedCorrectiveAnswers(toBuilderState(starter, separator), seedLabels)` with `correctiveAction` forced to `OFF`. In `form-create-view.tsx`, the starter branch of `onPick` calls `starterBuilderState(picked, separator, seed(picked.category))`; the `duplicateOf` branch stays `toBuilderState` (a copy keeps its source's corrective settings).

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm --filter @haccp/web exec vitest run src/features/forms/lib/form-builder.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/forms/lib/form-builder.ts apps/web/src/features/forms/lib/form-builder.test.ts apps/web/src/features/forms/components/create/form-create-view.tsx
git commit -m "feat(checks): start new checks with corrective action off"
```

---

### Task 3: Deep link to the When card

**Files:**
- Modify: `apps/web/src/features/checks/lib/paths.ts`
- Test: `apps/web/src/features/checks/lib/paths.test.ts` (new)

**Interfaces:**
- Produces: `type CheckCard = "what" | "when"`; `whenCardPath(formId: string): string`; `parseCheckCard(params: { card?: unknown; tab?: unknown; schedule?: unknown }): CheckCard | null`. `scheduleEditPath` and the `"schedule"` tab stay until Task 5.

- [ ] **Step 1: Write the failing tests**

```ts
it("links to a check's When card", () => {
  expect(whenCardPath("f1")).toBe("/dashboard/checks/f1?card=when");
});
it("reads the card, and sends old schedule links to When", () => {
  expect(parseCheckCard({ card: "when" })).toBe("when");
  expect(parseCheckCard({ card: "what" })).toBe("what");
  expect(parseCheckCard({ tab: "schedule" })).toBe("when");
  expect(parseCheckCard({ tab: "schedule", schedule: "s1" })).toBe("when");
  expect(parseCheckCard({ schedule: "s1" })).toBe("when");
  expect(parseCheckCard({ tab: "preview" })).toBeNull();
  expect(parseCheckCard({ card: ["when"] })).toBeNull();
  expect(parseCheckCard({})).toBeNull();
});
```

- [ ] **Step 2: Run to verify they fail** — `pnpm --filter @haccp/web exec vitest run src/features/checks/lib/paths.test.ts` → FAIL, not exported.
- [ ] **Step 3: Implement both functions in `paths.ts`.**
- [ ] **Step 4: Run to verify they pass** — same command → PASS.
- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/checks/lib/paths.ts apps/web/src/features/checks/lib/paths.test.ts
git commit -m "feat(checks): add a link that opens a check on its When card"
```

---

### Task 4: Cards, panels and their copy

Standalone components, not yet mounted. There are no component tests in this app; the gate is typecheck, lint and Task 5's walkthrough.

**Files:**
- Create: `apps/web/src/features/checks/components/choice-cards.tsx`, `plan-cards.tsx`, `what-panel.tsx`, `when-panel.tsx`
- Modify: `apps/web/messages/en.json`, `apps/web/messages/bg.json`, `apps/web/src/features/task-templates/components/builder/selected-targets.tsx` (copy only)

**Interfaces:**
- Consumes: Task 1's `CheckPlan`, `CheckWhen`, `PlanIssues`; `TargetPicker`, `CreateTargetResult`, `SelectedTargets`, `WhenFields`, `WindowFields`, `useScheduleLabels`, `checksPerDay`, `applyTargetSelection`, `draftTimes`, `draftWindow`.
- Produces:

```ts
// choice-cards.tsx — the card-style two-way toggle already used for "applies to"; value "" selects none.
export function ChoiceCards<T extends string>(props: {
  label: string;                       // aria-label
  value: T | "";
  options: { value: T; icon: LucideIcon; title: string; hint: string }[];
  invalid?: boolean;
  onChange: (value: T) => void;
}): ReactNode;

// plan-cards.tsx — same shell as CorrectiveCard: icon tile, title, one-line summary, full-card select button.
type CardProps = { selected: boolean; hasIssues: boolean; compact: boolean; onSelect: () => void };
export function WhatCard(props: CardProps & { appliesTo: FormAppliesTo | ""; plan: CheckPlan; itemNames: string[]; published: boolean }): ReactNode;
export function WhenCard(props: CardProps & { appliesTo: FormAppliesTo | ""; plan: CheckPlan; itemCount: number; published: boolean; locationName: string }): ReactNode;

// what-panel.tsx
export function WhatPanel(props: {
  idPrefix: string;
  appliesTo: FormAppliesTo | "";
  plan: CheckPlan;
  targets: TargetResponse[];
  fields: MeasurementField[];          // for each row's range
  issues: PlanIssues | null;           // null until issues are being shown
  locationName: string;
  layout: "desktop" | "mobile";
  onAppliesToChange: (value: FormAppliesTo) => void;
  onItemsChange: (targetIds: string[]) => void;
  onCreateTarget: (input: TargetInput) => Promise<CreateTargetResult>;
}): ReactNode;

// when-panel.tsx
export function WhenPanel(props: {
  idPrefix: string;
  plan: CheckPlan;
  itemCount: number;                   // 1 for a whole-location check
  issues: PlanIssues | null;
  published: boolean;
  locationName: string;
  layout: "desktop" | "mobile";
  onWhenChange: (when: Exclude<CheckWhen, "">) => void;
  onDraftChange: (patch: Partial<TaskDraft>) => void;
  onRemove: () => void;
}): ReactNode;
```

- [ ] **Step 1: Add the copy** under `ChecksPage.plan` in `en.json`, and the same keys in `bg.json`:

```json
"plan": {
  "divider": "Where and when",
  "held": "You have unsaved changes for {location}. Save the check, or discard them to see {current}.",
  "discardHeld": "Discard those changes",
  "what": {
    "title": "What it checks",
    "subtitle": "Who or what the check is filled in for",
    "edit": "Edit what it checks",
    "options": {
      "location": { "title": "The whole location", "hint": "Filled in once, for the location itself" },
      "per_item": { "title": "Specific equipment or areas", "hint": "Filled in once for each item you choose" }
    },
    "itemsLabel": "Items at {location}",
    "chosen": "{count} chosen",
    "onDemandNote": "Logged when needed, so staff choose the item each time.",
    "required": "Choose what this check covers.",
    "summary": {
      "undecided": "Choose what this check covers",
      "location": "The whole location",
      "items": "{count, plural, one {# item} other {# items}} · {names}",
      "noItems": "Add the items this check covers",
      "anyItem": "Any item · staff choose when they log it",
      "kindOnly": "Specific equipment or areas"
    }
  },
  "when": {
    "title": "When",
    "subtitle": "When staff fill it in at {location}",
    "edit": "Edit when it's done",
    "options": {
      "on_demand": { "title": "When needed", "hint": "Logged from Today whenever staff need it" },
      "scheduled": { "title": "On a schedule", "hint": "Shows up on Today on set days and times" }
    },
    "window": "Completion window",
    "windowOff": "Off · staff can fill it in any time that day",
    "windowOn": "Staff can fill it in only inside the window",
    "perDay": "{count, plural, one {# check} other {# checks}} a day at {location}",
    "nothingYet": "Nothing on Today yet",
    "remove": "Remove schedule",
    "removed": "Schedule removed",
    "required": "Choose when it's done.",
    "summary": {
      "undecided": "Choose when it's done",
      "onDemand": "When needed",
      "incomplete": "Add days and times",
      "notScheduled": "Not scheduled at {location}",
      "perDayChip": "{count} a day"
    }
  },
  "stopExtras": {
    "title": "Stop the other schedules?",
    "description": "Saving stops {count, plural, one {# other schedule} other {# other schedules}} of this check at {location}.",
    "cancel": "Cancel",
    "confirm": "Save"
  }
}
```

Also change `TasksPage.builder.targets.nothingChosenFor` to `"Nothing chosen yet. Use “{add}” to pick what this check covers."` (both locales).

- [ ] **Step 2: Build `ChoiceCards`** from the markup the "applies to" `ToggleGroup` uses in `form-settings-fields.tsx` (`group/card` items, pressed ring and icon tile). `aria-invalid` and a destructive border when `invalid`.

- [ ] **Step 3: Build `WhatCard` and `WhenCard`**

Summary line, first match wins. `todo` lines use `text-primary`, or `text-destructive` when `hasIssues`.

| WhatCard | Line |
|---|---|
| `appliesTo === ""` | `summary.undecided` (todo) |
| `location` | `summary.location` |
| `per_item`, `when === "on_demand"` | `summary.anyItem` |
| `per_item`, items chosen | `summary.items` — names through `summarizeTargetNames` |
| `per_item`, `when === "scheduled"` or not `published`, none chosen | `summary.noItems` (todo) |
| `per_item`, published, unscheduled, none chosen | `summary.kindOnly` |

| WhenCard | Line |
|---|---|
| `when === "on_demand"` | `summary.onDemand` |
| `when === "scheduled"`, days and times set | `labels.days(...) · labels.times(..., 3)`, plus a chip `summary.perDayChip` with `times × itemCount` |
| `when === "scheduled"`, incomplete | `summary.incomplete` (todo) |
| `when === ""`, not `published` | `summary.undecided` (todo) |
| `when === ""`, published | `summary.notScheduled` (muted) |

- [ ] **Step 4: Build `WhatPanel`**

Heading (`what.title`, `what.subtitle`), then `ChoiceCards` with options in the order `location`, `per_item`; `invalid` when `issues?.what === "undecided"`, with `what.required` under it. Below:
- `location` or `""`: nothing.
- `per_item` and `plan.when === "on_demand"`: `what.onDemandNote` as one `text-sm text-muted-foreground` line.
- `per_item` otherwise: `what.itemsLabel` with `what.chosen` at the right, `SelectedTargets` with `layout="mobile"` in both layouts (the panel is narrow), an **Add items** `Button` (`TasksPage.builder.targets.add`) opening `TargetPicker` in a `Popover` on desktop and a `ResponsiveFormSheet` on mobile, exactly as `task-builder.tsx` wires them today, and `TasksPage.builder.targets.required` when `issues?.what === "items"`.

`onItemsChange` receives the full next id list (toggle, set-many and remove all reduce to it).

- [ ] **Step 5: Build `WhenPanel`**

Heading (`when.title`, `when.subtitle`), then `ChoiceCards` with options in the order `on_demand`, `scheduled`; `invalid` when `issues?.when === "undecided"`, with `when.required` under it. Only when `plan.when === "scheduled"`:
- `WhenFields` with `layout="mobile"`, `daysError={issues?.when === "days"}`, `timesError={issues?.when === "times"}`.
- A bordered row: label `when.window`, hint `when.windowOn`/`when.windowOff`, and a `Switch` labelled `when.window`, bound to `draft.windowOn`.
- `WindowFields` with `layout="mobile"` **only while `draft.windowOn`** (so its "off" note never renders).
- A footer row: `when.perDay` with `times × itemCount`, or `when.nothingYet` at zero; and, when `published`, a `Button variant="link"` `when.remove` calling `onRemove`.

- [ ] **Step 6: Verify**

Run: `pnpm turbo typecheck lint --filter=@haccp/web`
Expected: both pass. Then check key parity:

```bash
node -e 'const k=o=>Object.entries(o).flatMap(([a,b])=>b&&typeof b=="object"?k(b).map(c=>a+"."+c):[a]);const e=k(require("./apps/web/messages/en.json")),b=k(require("./apps/web/messages/bg.json"));console.log(e.length,b.length,e.filter(x=>!b.includes(x)),b.filter(x=>!e.includes(x)))'
```
Expected: equal counts, two empty arrays.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/features/checks/components apps/web/messages apps/web/src/features/task-templates/components/builder/selected-targets.tsx
git commit -m "feat(checks): add the what-it-checks and when cards and panels"
```

---

### Task 5: Wire the builder

**Files:**
- Modify: `apps/web/src/features/forms/components/builder/form-builder.tsx`, `builder-inspector.tsx`, `form-settings-fields.tsx`, `form-card.tsx`, `publish-dialog.tsx`; `apps/web/src/features/forms/lib/form-builder.ts` (+ test); `apps/web/src/features/checks/lib/paths.ts` (+ test); `apps/web/src/features/checks/checks-manager.tsx`; `apps/web/src/app/[locale]/(dashboard)/dashboard/(admin)/checks/[formId]/page.tsx`; `apps/web/messages/en.json`, `bg.json`

**Interfaces:**
- Consumes: everything Tasks 1, 3 and 4 produce.
- Produces: `FormBuilder` props `initialCard?: CheckCard | null` (replaces `initialEditScheduleId`); `initialView?: "build" | "preview"`. `BuilderSelection` gains `{ kind: "what" } | { kind: "when" }`; `BuilderInspector` gains `what: ReactNode; when: ReactNode`. `BuilderState` loses `onDemand`; `toBuilderState` no longer reads it.

- [ ] **Step 1: Move the tests to the new shape, and watch them fail**

In `form-builder.test.ts`, drop `onDemand` from every `BuilderState` literal and from `toBuilderState` inputs, and add:

```ts
it("leaves when-needed to the check's plan", () => {
  expect(emptyBuilderState()).not.toHaveProperty("onDemand");
});
```

In `paths.test.ts` add:

```ts
it("has no schedule tab", () => {
  expect(parseCheckTab("schedule")).toBe("build");
  expect(checkPath("f1", "preview")).toBe("/dashboard/checks/f1?tab=preview");
});
```

Run: `pnpm --filter @haccp/web exec vitest run src/features/forms/lib/form-builder.test.ts src/features/checks/lib/paths.test.ts`
Expected: FAIL — `parseCheckTab("schedule")` returns `"schedule"`; the blank state still has `onDemand`.

- [ ] **Step 2: `form-builder.ts` and `paths.ts`**

Remove `onDemand` from `BuilderState`, `emptyBuilderState` and `toBuilderState`. `CheckTab` becomes `"build" | "preview"`; delete `scheduleEditPath`.

- [ ] **Step 3: Details lose "filled in for"**

`FormSettingsFields`: delete the applies-to `FieldSet`. `FormCard`: delete the `appliesTo` prop and its badge. In `form-builder.tsx`, `formHasIssues` is `issues.name || issues.category` only. `validateBuilder` still reports `appliesTo`; the What card shows it.

- [ ] **Step 4: Replace the schedule state in `form-builder.tsx`**

- State: `const [plan, setPlan] = useState<PlanState>(() => loadPlan(initialLocationId ?? locationId, mode.kind === "edit" && mode.form.onDemand, mode.kind === "edit" ? schedulesOfForm : []))`. Delete `schedules`, `editing`, `scheduleErrorKey`, the `Editing` type and every schedule-list handler.
- Location follow: when `plan.locationId !== locationId`, the plan is clean and `schedulesQuery.data` is loaded, reload with `loadPlan(locationId, plan.saved.when === "on_demand", ...)`. `heldFor` is the held location's name when `isHeld(plan, locationId)`.
- Derived: `liveTargetIds` from `targets`; `planProblems = planIssues(plan.draft, builder.appliesTo, publishedVersion !== null, liveTargetIds)`; `hasIssues` also true when `hasPlanIssues(planProblems)`; `issueCount` adds one per card with a problem (What counts `issues.appliesTo` or `planProblems.what`). `isDirty` uses `!samePlan(plan.draft, plan.saved)`. `stoppingCount = stopsEverywhere(plan) ? scheduleCountEverywhere : 0`. Delete `elsewhereCount`.
- `revealIssues` order: Details, first field with a problem, corrective, then What, then When; it selects the card (`open({ kind })`).
- The link by the submit button reads "N to finish": change `FormsPage.builder.issues` to `"{count} to finish"` (both locales).
- Selection: `initialCard` selects that card on load (and opens its sheet on mobile); otherwise unchanged.
- Views: `["build", "preview"]` only; remove `VIEW_ICONS.schedule`, `VIEW_LABEL_KEYS.schedule`, the `schedulePanel` branches and the `if (editing)` early return.

- [ ] **Step 5: Render the cards, panels and sheets**

Canvas (desktop and mobile), after `correctiveStep`: a divider like corrective's with `plan.divider`, then `WhatCard`, then `WhenCard` (`compact={isMobile}`, `hasIssues` only while issues are shown). Desktop: pass `what`/`when` nodes to `BuilderInspector`, which renders them in the same `p-5` wrapper as corrective. Mobile: two more `ResponsiveFormSheet`s (`sheet === "what" | "when"`, titles `plan.what.title` / `plan.when.title`, `closeLabel={t("done")}`).

While `heldFor !== null`, both panels render the held notice instead of their controls: an `Alert` with `plan.held` (`location: heldFor`, `current: location.name`) and an outline button `plan.discardHeld` that reloads the plan for the active location.

Handlers:
- `onAppliesToChange` → `patch({ appliesTo })`.
- `onItemsChange(ids)` → draft targets `applyTargetSelection(ids)`.
- `onCreateTarget` → the `createTarget` body from `task-builder.tsx` (create, add to the item list, map `TARGET_NAME_EXISTS` to `{ kind: "taken" }`), using `useTargetsMutations`.
- `onWhenChange(when)` → sets `plan.draft.when`; the days, times and items stay in the draft either way.
- `onDraftChange(patch)` → merges into `plan.draft.draft`.
- `onRemove` → `withoutSchedule(plan.draft)`, then `toast(t("plan.when.removed"))` with the existing Undo action restoring the previous `CheckPlan` (`UNDO_TOAST_MS`, `bottom-center`).

- [ ] **Step 6: Save**

`input.onDemand = plan.draft.when === "on_demand"`; `input.schedules = planSchedules(plan, savedAppliesTo, liveTargetIds)`; `base.schedules = plan.base`; `locationId: plan.locationId`. After a save: `setPlan(loadPlan(plan.locationId, response.form.onDemand, response.schedules))`.

`handlePublish`: issues first (unchanged). Then, if `plan.extraCount > 0` and this click has not confirmed it yet, open a `ResponsiveAlertDialog` with `plan.stopExtras.*` (`count: plan.extraCount`, `location: location.name`); Cancel closes it and changes nothing; Confirm continues to the existing branch (`definitionChanged` → publish dialog, else `stoppingCount > 0` → stop-schedules dialog, else `save()`).

A schedule error from the API (`scheduleIndexOf(error.details) !== null`) selects the When card and shows issues; the toast is unchanged. `FORM_NAME_EXISTS` handling is unchanged.

- [ ] **Step 7: Publish dialog and links**

`PublishDialog`: delete `needsSchedule`, `onSchedule` and the "add a schedule" button; the done step always shows `doneDescription`. Change `FormsPage.publish.createDescription` to `"{name} goes on staff's Today list as soon as it is published."` and delete `doneNeedsSchedule` and `setSchedule` (both locales).
`[formId]/page.tsx`: `searchParams` also reads `card`; pass `initialView={parseCheckTab(tab)}` and `initialCard={parseCheckCard({ card, tab, schedule })}`.
`checks-manager.tsx`: the day plan's `onEdit` pushes `whenCardPath(schedule.formId)`.

- [ ] **Step 8: Run everything**

Run: `pnpm --filter @haccp/web test` — Expected: PASS.
Run: `pnpm turbo typecheck lint --filter=@haccp/web` — Expected: pass (files deleted in Task 6 may still compile; unused-file noise is Task 6's).

- [ ] **Step 9: Walk it in the browser**

`pnpm docker:up`, start the app with the preview tools (never `pnpm dev` in Bash), sign in as an admin, and check each of these against the mockup:

1. New blank check: neither choice selected in either panel, corrective off; Publish shows both cards red and "to finish"; choosing "The whole location" shows nothing under it; "When needed" shows nothing under it; publish succeeds.
2. New check from a starter: kind preselected, When undecided, corrective off.
3. Existing scheduled check: When card reads days · times with the per-day chip; add a time, save; reload shows it.
4. Per-item check: add an item, remove one, create one inline from the picker; save; Today shows a check per item.
5. Remove schedule → card reads "Not scheduled at …"; Undo restores it; remove and save; the check leaves Today.
6. Scheduled → "When needed" on a published check asks to stop schedules, then saves.
7. `…/checks/<id>?tab=schedule` opens Build with When selected.
8. Phone width: both cards open bottom sheets; the picker opens from the What sheet.

- [ ] **Step 10: Commit**

```bash
git add apps/web
git commit -m "feat(checks): edit what a check covers and when on the build canvas"
```

---

### Task 6: Remove what nothing uses

**Files:**
- Delete: `apps/web/src/features/checks/components/check-schedule.tsx`, `apps/web/src/features/checks/lib/schedule-drafts.ts`, `schedule-drafts.test.ts`, `apps/web/src/features/task-templates/components/builder/task-builder.tsx`, `builder-preview.tsx`
- Modify: whatever knip then reports (`builder-section.tsx` keeps only `SubPanel`; `task-draft.ts` loses `builderSections`, `SECTION_OF`, `missingSteps` and their tests if unused; `day-timeline.tsx` stays for the day plan), `apps/web/messages/en.json`, `bg.json`, `CLAUDE.md`

- [ ] **Step 1: Delete the five files, then let knip name the rest**

Run: `pnpm knip`
Expected after cleanup: no unused files, exports or dependencies.

- [ ] **Step 2: Prune dead copy**

Remove `ChecksPage.schedule`, `FormsPage.builder.modeSchedule`, `FormsPage.builder.appliesToLabel`, `FormsPage.builder.appliesToMissing`, `FormsPage.builder.scheduleRemoved`, and every `TasksPage.builder.*` key whose only readers were the deleted files. Before deleting a key, grep its last path segment under `apps/web/src`; keep it if anything still reads it. Both locales, then re-run Task 4's parity command.

- [ ] **Step 3: Update `CLAUDE.md`**

The i18n line states the key count ("1193 each"); set it to the new count the parity command prints.

- [ ] **Step 4: Verify the whole repo's checks**

Run: `pnpm turbo typecheck lint test --filter=@haccp/web...` and `pnpm format:check`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add -A apps/web CLAUDE.md
git commit -m "refactor(checks): remove the schedule list and full-page schedule editor"
```

---

### Task 7: E2E journey

**Files:**
- Delete: `e2e/tests/tasks/schedule-builder.spec.ts`
- Create: `e2e/tests/checks/where-and-when.spec.ts`
- Modify: `e2e/support/tasks.ts` only if `rowByKey` is left unused (remove it)

The suite pins `en`, so role names are the English copy above. Prefer roles and labels; add a `data-testid` only where no role fits. It needs the seeded Clerk users (`e2e/README.md`) and cannot run without them — say so in the PR if it was not run.

The scratch checks carry schedules left by earlier runs of the old spec, several per check. Start each test from none: a `beforeEach` that lists the location's task templates through the API and deletes those of the scratch form with the per-template endpoint the support helpers already use. Otherwise the first save meets the "Stop the other schedules?" dialog. Test 4 makes its own schedule first with `createTask` from `e2e/support/tasks.ts`.

- [ ] **Step 1: Write the spec**, reusing `apiContext`, `ensureE2eForms` (`scratchTick`, `scratchReading`) and the old spec's `pickTimes` helper:

1. *"a schedule with no window is saved from the When card"* — open `…/checks/<scratchTick>?card=when`; press **On a schedule**; pick `08:00`; the **Completion window** switch is not checked; submit; the `PUT …/checks/<id>` response has one schedule with `scheduledTimes: ["08:00"]`; "Check saved." shows.
2. *"an incomplete schedule points at the When card instead of saving"* — choose **On a schedule**, pick no time, submit; "Add at least one time." is visible and no `PUT` is sent.
3. *"items, eight times and a window survive a reload"* — on `scratchReading`: What it checks → **Add items** → create an item inline (as the old spec did) → the row's **Remove <name>** button is visible; When → eight times `08:00`–`22:00` every two hours → turn the window on → **Opens** `30 min`, **Overdue** `1 h`; save; reload; the When card shows "8× · every 2 h, 08:00–22:00" and the What card names the item.
4. *"removing the schedule takes the check off this location"* — on a scheduled scratch check press **Remove schedule**; the When card reads "Not scheduled at"; save; the `PUT` response has `schedules: []`.

- [ ] **Step 2: Run it**

Run: `pnpm --filter @haccp/e2e test:e2e tests/checks/where-and-when.spec.ts`
Expected: 4 passed, or skipped where the Clerk secrets are absent (then record that it was not run).

- [ ] **Step 3: Commit**

```bash
git add -A e2e
git commit -m "test(e2e): cover the check builder's where-and-when cards"
```

---

## After the last task

Push and open the PR only when the user says so: title `feat(checks): one item list and one schedule per check`, body with a summary, the test plan (unit, walkthrough list from Task 5, e2e run or not run), and the Linear `HACCP-*` issue — ask for its id.
