import {
  addCalendarDays,
  zonedDateString,
  currentInstant,
} from "@haccp/shared";
import { eq, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { checkSchedules } from "../../src/core/db/schema/index.js";
import { listChecks, saveCheck } from "./harness/checks.js";
import { seedTwoTenants, type TwoTenantWorld } from "./harness/fixtures.js";
import { apiRequest, asAdmin } from "./harness/request.js";

const CRON_SECRET = process.env.CRON_SECRET ?? "test-cron-secret-integration";

/** seedOrganization inserts schedules at "now" — backdate so today's slot is never cut off by the "not retroactive" guard regardless of run time. */
async function backdateAlphaSchedules(world: TwoTenantWorld): Promise<void> {
  await db
    .update(checkSchedules)
    .set({ createdAt: Temporal.Instant.from("2020-01-01T00:00:00Z") })
    .where(
      inArray(checkSchedules.id, [
        world.alpha.schedules.temperature.id,
        world.alpha.schedules.cleaning.id,
      ]),
    );
}

/**
 * HACCP-11: a schedule left out of a check's save is archived in place — active
 * reads and Today must stop seeing it, but the row itself is preserved.
 */
describe("Check schedule archive on delete", () => {
  let world: TwoTenantWorld;

  beforeEach(async () => {
    world = await seedTwoTenants(db);
  });

  /** Saves the cleaning check with no schedules, which stops its one schedule. */
  function stopCleaningSchedule() {
    return saveCheck(
      asAdmin(world.alpha),
      world.alpha.locations.main.id,
      world.alpha.checks.cleaning.id,
      { schedules: [] },
    );
  }

  function saveCleaningWithSchedule(id: string) {
    return saveCheck(
      asAdmin(world.alpha),
      world.alpha.locations.main.id,
      world.alpha.checks.cleaning.id,
      {
        schedules: [
          { id, weekdays: ["monday"], scheduledTimes: ["09:00"], targets: [] },
        ],
      },
    );
  }

  it("sets archivedAt instead of removing the row", async () => {
    const response = await stopCleaningSchedule();

    expect(response.status).toBe(200);

    const [row] = await db
      .select()
      .from(checkSchedules)
      .where(eq(checkSchedules.id, world.alpha.schedules.cleaning.id));

    expect(row?.archivedAt).not.toBeNull();
  });

  it("returns not found for a schedule that is already archived", async () => {
    await stopCleaningSchedule();

    const response = await saveCleaningWithSchedule(
      world.alpha.schedules.cleaning.id,
    );

    expect(response.status).toBe(404);
  });

  it("returns not found for an unknown schedule id", async () => {
    const response = await saveCleaningWithSchedule(
      "00000000-0000-4000-8000-000000000000",
    );

    expect(response.status).toBe(404);
  });

  it("hides the archived schedule from the active admin list", async () => {
    await stopCleaningSchedule();

    const { items } = await listChecks(
      asAdmin(world.alpha),
      world.alpha.locations.main.id,
    );

    const scheduleIds = items.flatMap((item) =>
      item.schedules.map((schedule) => schedule.id),
    );
    expect(scheduleIds).not.toContain(world.alpha.schedules.cleaning.id);
    expect(scheduleIds).toContain(world.alpha.schedules.temperature.id);
  });

  it("stops Today from listing schedules from an archived schedule", async () => {
    await backdateAlphaSchedules(world);

    // Materializes today's occurrence for both seeded schedules (HACCP-12) so Today (HACCP-15) has something to read.
    const materialize = await apiRequest(
      "/internal/check-occurrences/materialize",
      {
        method: "GET",
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      },
    );
    expect(materialize.status).toBe(200);

    // A future, not-yet-due date: today's own occurrence is protected (already due) and
    // must survive an archive untouched — a separate invariant covered elsewhere.
    const futureDate = addCalendarDays(
      zonedDateString(currentInstant(), world.alpha.timeZone),
      1,
    );

    await stopCleaningSchedule();

    const response = await apiRequest(
      `/locations/${world.alpha.locations.main.id}/today?date=${futureDate}`,
      { method: "GET", actor: asAdmin(world.alpha) },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      sections: Record<string, { checkScheduleId: string }[]>;
    };
    const allItems = Object.values(body.sections).flat();
    expect(
      allItems.some(
        (item) => item.checkScheduleId === world.alpha.schedules.cleaning.id,
      ),
    ).toBe(false);
    expect(
      allItems.some(
        (item) => item.checkScheduleId === world.alpha.schedules.temperature.id,
      ),
    ).toBe(true);
  });
});
