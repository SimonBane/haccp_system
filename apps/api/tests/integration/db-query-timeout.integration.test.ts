import {
  API_ERROR_CODE,
  apiErrorSchema,
  zonedDateString,
  currentInstant,
} from "@haccp/shared";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";
import { apiRequest, asEmployee } from "./harness/request.js";

describe("database query timeout", () => {
  const { options } = db.$client;
  const configured = options.query_timeout;
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "query-timeout" });
  });

  afterEach(() => {
    options.query_timeout = configured;
  });

  function getToday() {
    const date = zonedDateString(currentInstant(), org.timeZone);
    return apiRequest(
      `/locations/${org.locations.main.id}/today?date=${date}`,
      {
        actor: asEmployee(org),
      },
    );
  }

  it("limits every query", () => {
    expect(configured).toBe(10);
  });

  it("answers 503 when a query gets no answer in time, then recovers", async () => {
    options.query_timeout = 0.3;

    // The lock leaves the request's query waiting, as a silent server would.
    const blocked = await db.transaction(async (tx) => {
      await tx.execute(
        sql`lock table check_occurrences in access exclusive mode`,
      );
      return getToday();
    });

    expect(blocked.status).toBe(503);
    expect(apiErrorSchema.parse(await blocked.json()).error).toBe(
      API_ERROR_CODE.SERVICE_UNAVAILABLE,
    );

    expect((await getToday()).status).toBe(200);
  });
});
