import { tenantContextResponseSchema } from "@haccp/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { tenantCache } from "../../src/modules/tenant/tenant-cache.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";
import { apiRequest, asAdmin, asEmployee } from "./harness/request.js";

/** The cache outlives a request by two days, so a write that misses it is stale for everyone. */
describe("tenant cache", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "tenantcache" });
  });

  async function currentTenant() {
    const response = await apiRequest("/tenant/current", {
      actor: asAdmin(org),
    });
    expect(response.status).toBe(200);
    return tenantContextResponseSchema.parse(await response.json());
  }

  async function write(method: string, path: string, body?: object) {
    // Warm, or a write that forgets to invalidate would still pass.
    await currentTenant();
    expect(await tenantCache.get(org.clerkOrgId)).not.toBeNull();

    const response = await apiRequest(path, {
      method,
      actor: asAdmin(org),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    expect(response.ok).toBe(true);
  }

  it("shows a changed organization setting on the next request", async () => {
    await write("PATCH", "/organizations/current", {
      timezone: "Europe/Athens",
    });

    expect((await currentTenant()).organization.timezone).toBe("Europe/Athens");
  });

  it("shows a renamed organization on the next request", async () => {
    await write("PATCH", "/organizations/current/name", { name: "Renamed" });

    expect((await currentTenant()).organization.name).toBe("Renamed");
  });

  it("shows created, renamed and deleted locations on the next request", async () => {
    const names = async () =>
      (await currentTenant()).locations.map((location) => location.name);

    await write("POST", "/locations", { name: "Bakery" });
    expect(await names()).toContain("Bakery");

    const bakery = (await currentTenant()).locations.find(
      (location) => location.name === "Bakery",
    );
    await write("PATCH", `/locations/${bakery?.id}`, { name: "Pastry" });
    expect(await names()).toContain("Pastry");

    await write("DELETE", `/locations/${bakery?.id}`);
    expect(await names()).not.toContain("Pastry");
  });

  it("names the person who asks, not whoever filled the cache", async () => {
    await currentTenant();

    const response = await apiRequest("/tenant/current", {
      actor: asEmployee(org),
    });
    const { user } = tenantContextResponseSchema.parse(await response.json());

    expect(user).toEqual({
      firstName: "Emil",
      lastName: "Employee",
      email: org.employee.email,
      imageUrl: "",
    });
  });
});
