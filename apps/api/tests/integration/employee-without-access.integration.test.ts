import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { clerkFake } from "./harness/clerk-fake.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";
import { apiRequest, asAdmin } from "./harness/request.js";

describe("Staff without an email", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "noaccess" });
  });

  const staff = (over: Record<string, unknown> = {}) => ({
    firstName: "Иван",
    lastName: "Петров",
    position: "Месар",
    locationIds: [org.locations.main.id],
    ...over,
  });

  const post = (body: unknown) =>
    apiRequest("/employees", {
      method: "POST",
      actor: asAdmin(org),
      body: JSON.stringify(body),
    });

  it("creates staff with no email as a draft employee", async () => {
    const res = await post(staff());

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      email: null,
      position: "Месар",
      status: "draft",
      role: "org:employee",
      locationIds: [org.locations.main.id],
    });
    expect(
      clerkFake.client.organizations.createOrganizationInvitation,
    ).not.toHaveBeenCalled();
  });

  const json = async (res: Response) => (await res.json()) as any;

  it("creates two people with the same name and no email", async () => {
    const [a, b] = [await post(staff()), await post(staff())];

    expect([a.status, b.status]).toEqual([201, 201]);
    expect((await json(a)).id).not.toBe((await json(b)).id);
  });

  it("stores a blank position as none", async () => {
    const res = await post(staff({ position: "   " }));

    expect((await json(res)).position).toBeNull();
  });

  it("refuses to invite on create without an email", async () => {
    expect((await post(staff({ inviteNow: true }))).status).toBe(400);
  });

  it("lists staff with and without an email together", async () => {
    await post(staff());
    const list = await json(
      await apiRequest("/employees", { actor: asAdmin(org) }),
    );

    expect(list.items.map((e: { email: string | null }) => e.email)).toEqual(
      expect.arrayContaining([null, org.admin.email]),
    );
  });
});
