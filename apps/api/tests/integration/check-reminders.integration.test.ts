import {
  API_ERROR_CODE,
  checkBaseOf,
  checkResponseSchema,
  type CheckResponse,
} from "@haccp/shared";
import { asc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { checkOccurrences, reminders } from "../../src/core/db/schema/index.js";
import {
  createCheck,
  deleteCheck,
  getCheck,
  listChecks,
  postCheck,
  saveCheck,
  scheduleInputs,
  type CheckChange,
  type CheckDraft,
  type ScheduleDraft,
} from "./harness/checks.js";
import {
  CLEANING_DEFINITION,
  seedOrganization,
  type SeededOrg,
} from "./harness/fixtures.js";
import { apiRequest, asAdmin } from "./harness/request.js";

const daily: ScheduleDraft = {
  weekdays: [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
  ],
  scheduledTimes: ["23:45"],
};

const at = (...offsets: number[]) =>
  offsets.map((offsetMinutes) => ({ offsetMinutes }));

const cleaning = (draft: CheckDraft = {}): CheckDraft => ({
  category: "cleaning",
  appliesTo: "location",
  definition: CLEANING_DEFINITION,
  schedules: [daily],
  ...draft,
});

describe("a check's reminders (HTTP)", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "reminders" });
  });

  const locationId = () => org.locations.main.id;
  const create = (draft?: CheckDraft) =>
    createCheck(asAdmin(org), locationId(), cleaning(draft));

  async function save(
    checkId: string,
    change: CheckChange,
  ): Promise<CheckResponse> {
    const response = await saveCheck(
      asAdmin(org),
      locationId(),
      checkId,
      change,
    );
    expect(response.status).toBe(200);
    return checkResponseSchema.parse(await response.json());
  }

  const stored = (checkId: string) =>
    db
      .select()
      .from(reminders)
      .where(eq(reminders.checkId, checkId))
      .orderBy(asc(reminders.offsetMinutes));

  it("creates a check with its reminders, sorted by offset", async () => {
    const created = await create({ reminders: at(30, -10) });

    expect(created.reminders).toEqual(at(-10, 30));
    const { reminders: read } = await getCheck(
      asAdmin(org),
      locationId(),
      created.check.id,
    );
    expect(read).toEqual(at(-10, 30));
    const pins = {
      organizationId: org.organizationId,
      locationId: locationId(),
      checkId: created.check.id,
    };
    expect(await stored(created.check.id)).toMatchObject([
      { ...pins, offsetMinutes: -10 },
      { ...pins, offsetMinutes: 30 },
    ]);
  });

  it("adds and removes reminders and leaves the kept one's row alone", async () => {
    const { check } = await create({ reminders: at(-10, 30) });
    const [kept] = await stored(check.id);

    const saved = await save(check.id, { reminders: at(-10, 5) });

    expect(saved.reminders).toEqual(at(-10, 5));
    const after = await stored(check.id);
    expect(after.map((row) => row.offsetMinutes)).toEqual([-10, 5]);
    expect(after[0]).toEqual(kept);
  });

  it("keeps reminders when a save leaves them out", async () => {
    const { check } = await create({ reminders: at(-10, 30) });

    const saved = await save(check.id, { name: "Renamed" });

    expect(saved.reminders).toEqual(at(-10, 30));
  });

  it("clears reminders with an empty list", async () => {
    const { check } = await create({ reminders: at(-10) });

    const saved = await save(check.id, { reminders: [] });

    expect(saved.reminders).toEqual([]);
    expect(await stored(check.id)).toEqual([]);
  });

  it("drops reminders when the last schedule goes, even if the save leaves them out", async () => {
    const { check } = await create({ reminders: at(-10) });

    const saved = await save(check.id, { schedules: [] });

    expect(saved.reminders).toEqual([]);
    expect(await stored(check.id)).toEqual([]);
  });

  it("drops reminders when the check becomes logged when needed", async () => {
    const { check } = await create({ reminders: at(-10) });

    await save(check.id, { onDemand: true, schedules: [] });

    expect(await stored(check.id)).toEqual([]);
  });

  it("drops reminders when the check is deleted", async () => {
    const { check } = await create({ reminders: at(-10) });

    const response = await deleteCheck(asAdmin(org), locationId(), check.id);

    expect(response.status).toBe(204);
    expect(await stored(check.id)).toEqual([]);
  });

  it.each([
    ["no schedule", { schedules: [], reminders: at(-10) }],
    ["a repeat", { reminders: at(-10, -10) }],
    ["a fraction", { reminders: at(10.5) }],
    ["an offset beyond a day", { reminders: at(1441) }],
  ])("refuses reminders with %s", async (_reason, draft) => {
    const response = await postCheck(
      asAdmin(org),
      locationId(),
      cleaning(draft),
    );

    expect(response.status).toBe(400);
  });

  it("publishes nothing and leaves upcoming checks alone when only reminders change", async () => {
    const created = await create();
    const occurrenceIds = async () =>
      (
        await db
          .select({ id: checkOccurrences.id })
          .from(checkOccurrences)
          .where(eq(checkOccurrences.checkScheduleId, created.schedules[0].id))
          .orderBy(asc(checkOccurrences.id))
      ).map(({ id }) => id);
    const before = await occurrenceIds();
    expect(before.length).toBeGreaterThan(0);

    const saved = await save(created.check.id, { reminders: at(-10) });

    expect(saved.reminders).toEqual(at(-10));
    expect(saved.check.latestVersion.id).toBe(created.check.latestVersion.id);
    expect(await occurrenceIds()).toEqual(before);
  });

  it("refuses a save over someone else's reminder change", async () => {
    const opened = await create({ reminders: at(-10) });
    await save(opened.check.id, { reminders: at(5) });

    const response = await apiRequest(
      `/locations/${locationId()}/checks/${opened.check.id}`,
      {
        method: "PUT",
        actor: asAdmin(org),
        body: JSON.stringify({
          name: opened.check.name,
          category: opened.check.category,
          appliesTo: opened.check.appliesTo,
          onDemand: false,
          definition: opened.check.latestVersion.definition,
          schedules: scheduleInputs(opened),
          reminders: at(30),
          base: checkBaseOf(opened.check, opened.schedules),
        }),
      },
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: API_ERROR_CODE.CHECK_CHANGED,
    });
    expect(
      (await stored(opened.check.id)).map((row) => row.offsetMinutes),
    ).toEqual([5]);
  });

  it("lists each check with its own reminders", async () => {
    const one = await create({ reminders: at(-10) });
    const two = await create({ reminders: at(5, 0) });
    const none = await create();

    const { items } = await listChecks(asAdmin(org), locationId());

    const byCheck = new Map(
      items.map((item) => [item.check.id, item.reminders]),
    );
    expect(byCheck.get(one.check.id)).toEqual(at(-10));
    expect(byCheck.get(two.check.id)).toEqual(at(0, 5));
    expect(byCheck.get(none.check.id)).toEqual([]);
  });
});
