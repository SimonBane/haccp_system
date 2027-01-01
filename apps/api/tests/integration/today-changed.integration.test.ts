import { randomUUID } from "node:crypto";
import {
  addCalendarDays,
  checkRecordResponseSchema,
  currentInstant,
  LIVE_EVENT,
  liveTopic,
  zonedDateString,
  zonedTimeString,
} from "@haccp/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleBackground } from "../../src/core/background.js";
import { db } from "../../src/core/db/client.js";
import { checkRecords, checks } from "../../src/core/db/schema/index.js";
import { recipientRepository } from "../../src/modules/memberships/recipient.repository.js";
import { saveCheck } from "./harness/checks.js";
import {
  CLEANING_DEFINITION,
  CLEANING_FIELD_ID,
  FRIDGE_FIELD_ID,
  seedMember,
  seedOccurrence,
  seedOrganization,
  type SeededOrg,
} from "./harness/fixtures.js";
import { apiRequest, asAdmin, asEmployee } from "./harness/request.js";
import { supabaseFake } from "./harness/supabase-fake.js";

const CLEANED = { values: { [CLEANING_FIELD_ID]: true } };

describe("Today changed", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "today-changed" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const today = () => zonedDateString(currentInstant(), org.timeZone);

  const occurrence = (
    type: "temperature" | "cleaning" = "cleaning",
    occurrenceDate = today(),
  ) => seedOccurrence(db, org, { type, occurrenceDate });

  const send = (path: string, method: string, body?: object) =>
    apiRequest(`/locations/${org.locations.main.id}/today${path}`, {
      method,
      actor: asEmployee(org),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  const record = (occurrenceId: string, body: object = CLEANED) =>
    send(`/occurrences/${occurrenceId}/record`, "POST", body);

  async function saved(response: Response) {
    expect(response.ok).toBe(true);
    return checkRecordResponseSchema.parse(await response.json());
  }

  /** A record to change, with its own message already out of the way. */
  async function recorded() {
    const first = await saved(await record(await occurrence()));
    await settleBackground();
    supabaseFake.clearRequests();
    return first;
  }

  const SAVES: Record<string, () => Promise<Response>> = {
    "a first record": async () => record(await occurrence()),
    "a correction": async () => {
      const { id, recordedAt } = await recorded();
      return send(`/records/${id}`, "PUT", {
        ...CLEANED,
        seenRecordedAt: recordedAt,
      });
    },
    "an undo": async () => {
      const { id } = await recorded();
      return send(`/records/${id}`, "DELETE");
    },
    "an Anytime entry": async () => {
      await db
        .update(checks)
        .set({ onDemand: true })
        .where(eq(checks.id, org.checks.cleaning.id));
      const now = currentInstant();
      return send(`/checks/${org.checks.cleaning.id}/records`, "POST", {
        ...CLEANED,
        checkVersionId: org.checks.cleaning.versionId,
        targetId: null,
        entryDate: zonedDateString(now, org.timeZone),
        entryTime: zonedTimeString(now, org.timeZone),
      });
    },
  };

  async function messages() {
    await settleBackground();
    return supabaseFake.requests.map((request) =>
      [...request].sort((a, b) => a.topic.localeCompare(b.topic)),
    );
  }

  const toEveryoneAtMain = (date?: string) =>
    [org.admin.clerkUserId, org.employee.clerkUserId]
      .map(liveTopic)
      .sort()
      .map((topic) => ({
        topic,
        event: LIVE_EVENT.TODAY,
        private: true,
        payload: { locationId: org.locations.main.id, ...(date && { date }) },
      }));

  const edit = (path: string, method: string, body?: object) =>
    apiRequest(`/locations/${org.locations.main.id}${path}`, {
      method,
      actor: asAdmin(org),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  const FREEZER = { name: "Freezer", kind: "equipment" };

  const ADMIN_EDITS: Record<string, () => Promise<Response>> = {
    "a new check": () =>
      edit("/checks", "POST", {
        name: "Floors",
        category: "cleaning",
        appliesTo: "location",
        onDemand: true,
        definition: CLEANING_DEFINITION,
        schedules: [],
      }),
    "a changed check": () =>
      saveCheck(asAdmin(org), org.locations.main.id, org.checks.cleaning.id, {
        name: "Cleaning, renamed",
      }),
    "a deleted check": () =>
      edit(`/checks/${org.checks.cleaning.id}`, "DELETE"),
    "a new item": () => edit("/targets", "POST", FREEZER),
    "a changed item": () =>
      edit(`/targets/${org.targets.fridge.id}`, "PATCH", FREEZER),
    "a copied item": () =>
      edit(`/targets/${org.targets.fridge.id}/duplicate`, "POST", {
        target: FREEZER,
      }),
    "a deleted item": () => edit(`/targets/${org.targets.fridge.id}`, "DELETE"),
  };

  it.each(Object.keys(SAVES))(
    "%s tells everyone at the location once",
    async (name) => {
      const { entryDate } = await saved(await SAVES[name]());

      expect(await messages()).toStrictEqual([toEveryoneAtMain(entryDate)]);
    },
  );

  it.each(Object.keys(ADMIN_EDITS))(
    "%s tells everyone at the location once, about every day",
    async (name) => {
      expect((await ADMIN_EDITS[name]()).ok).toBe(true);

      expect(await messages()).toStrictEqual([toEveryoneAtMain()]);
    },
  );

  it("sends nothing when an admin's edit is refused", async () => {
    const noCheck = await edit(`/checks/${randomUUID()}`, "DELETE");
    const noItem = await edit(`/targets/${randomUUID()}`, "DELETE");
    const taken = await edit("/targets", "POST", {
      name: org.targets.fridge.name,
      kind: "equipment",
    });

    expect([noCheck.status, noItem.status, taken.status]).toEqual([
      404, 404, 409,
    ]);
    expect(await messages()).toEqual([]);
  });

  it("tells nobody assigned only to another location, removed, or in another organization", async () => {
    await seedMember(db, org, {
      clerkUserId: `user_${randomUUID()}`,
      locationIds: [org.locations.annex.id],
    });
    await seedMember(db, org, {
      clerkUserId: `user_${randomUUID()}`,
      removed: true,
    });
    await seedOrganization(db, { slug: "today-changed-other" });

    await saved(await record(await occurrence()));

    expect(await messages()).toStrictEqual([toEveryoneAtMain(today())]);
  });

  it("sends nothing when the save is refused", async () => {
    const { occurrenceId } = await recorded();

    const unseen = await record(occurrenceId!);
    const unexplained = await record(await occurrence("temperature"), {
      values: { [FRIDGE_FIELD_ID]: 12 },
    });

    expect([unseen.status, unexplained.status]).toEqual([409, 400]);
    expect(await messages()).toEqual([]);
  });

  it("answers before the message is sent", async () => {
    const release = supabaseFake.hold();

    try {
      const response = await record(await occurrence());

      expect(response.status).toBe(201);
      await vi.waitFor(() => expect(supabaseFake.requests).toHaveLength(1));
    } finally {
      release();
    }
    await settleBackground();
  });

  it("still saves when the recipients can't be found", async () => {
    const lookup = vi
      .spyOn(recipientRepository, "findActive")
      .mockRejectedValue(new Error("the lookup failed"));
    const occurrenceId = await occurrence();

    const response = await record(occurrenceId);

    expect(response.status).toBe(201);
    expect(await messages()).toEqual([]);
    expect(lookup).toHaveBeenCalledOnce();
    expect(
      await db
        .select()
        .from(checkRecords)
        .where(eq(checkRecords.occurrenceId, occurrenceId)),
    ).toHaveLength(1);
  });

  it("names the day of the check, not today, for yesterday's check", async () => {
    const yesterday = addCalendarDays(today(), -1);

    await saved(await record(await occurrence("cleaning", yesterday)));

    expect(await messages()).toStrictEqual([toEveryoneAtMain(yesterday)]);
  });
});
