import { API_ERROR_CODE, locationResponseSchema } from "@haccp/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { createCheck, deleteCheck } from "./harness/checks.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";
import { apiRequest, asAdmin } from "./harness/request.js";

describe("Locations", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "locations" });
  });

  it("creates and renames a location", async () => {
    const createdResponse = await apiRequest("/locations", {
      method: "POST",
      actor: asAdmin(org),
      body: JSON.stringify({ name: "Bakery" }),
    });

    expect(createdResponse.status).toBe(201);
    const created = locationResponseSchema.parse(await createdResponse.json());
    expect(created.name).toBe("Bakery");
    expect(created.organizationId).toBe(org.organizationId);
    expect(created.isDefault).toBe(false);

    const renamedResponse = await apiRequest(`/locations/${created.id}`, {
      method: "PATCH",
      actor: asAdmin(org),
      body: JSON.stringify({ name: "Pastry" }),
    });

    expect(renamedResponse.status).toBe(200);
    const renamed = locationResponseSchema.parse(await renamedResponse.json());
    expect(renamed.id).toBe(created.id);
    expect(renamed.name).toBe("Pastry");
  });

  it("refuses to delete a location whose only checks are deleted ones", async () => {
    const createdResponse = await apiRequest("/locations", {
      method: "POST",
      actor: asAdmin(org),
      body: JSON.stringify({ name: "Kiosk" }),
    });
    const kiosk = locationResponseSchema.parse(await createdResponse.json());
    const check = await createCheck(asAdmin(org), kiosk.id, { name: "Temp" });
    const archived = await deleteCheck(asAdmin(org), kiosk.id, check.check.id);
    expect(archived.status).toBe(204);

    const response = await apiRequest(`/locations/${kiosk.id}`, {
      method: "DELETE",
      actor: asAdmin(org),
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: API_ERROR_CODE.LOCATION_HAS_DEPENDENCIES,
    });
  });
});
