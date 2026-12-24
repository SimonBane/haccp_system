import { ClerkAPIResponseError } from "@clerk/backend/errors";
import { eq } from "drizzle-orm";
import {
  employeeListResponseSchema,
  employeeResponseSchema,
} from "@haccp/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { users } from "../../src/core/db/schema/users.js";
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

  const json = async (res: Response) =>
    employeeResponseSchema.parse(await res.json());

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
    const list = employeeListResponseSchema.parse(
      await (await apiRequest("/employees", { actor: asAdmin(org) })).json(),
    );

    expect(list.items.map((e) => e.email)).toEqual(
      expect.arrayContaining([null, org.admin.email]),
    );
  });
  const addStaff = async () => json(await post(staff()));

  const patch = (id: string, body: unknown) =>
    apiRequest(`/employees/${id}/profile`, {
      method: "PATCH",
      actor: asAdmin(org),
      body: JSON.stringify(body),
    });

  const invite = (id: string, body?: unknown) =>
    apiRequest(`/employees/${id}/invite`, {
      method: "POST",
      actor: asAdmin(org),
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const invitations = () =>
    clerkFake.client.organizations.createOrganizationInvitation.mock.calls
      .length;

  it("changes the position of an active employee", async () => {
    const res = await patch(org.employee.membershipId, {
      position: "Управител",
    });

    expect(res.status).toBe(200);
    expect((await json(res)).position).toBe("Управител");
  });

  it("still refuses name changes for an active employee", async () => {
    const res = await patch(org.employee.membershipId, {
      position: "Управител",
      firstName: "X",
    });

    expect(res.status).toBe(400);
  });

  it("refuses to invite staff with no email when none is sent", async () => {
    const s = await addStaff();
    const before = invitations();
    const res = await invite(s.id);

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "EMPLOYEE_EMAIL_REQUIRED",
    );
    expect(invitations()).toBe(before);
  });

  it.each([
    ["no content type", {}],
    ["a JSON content type", { "content-type": "application/json" }],
  ])(
    "invites a draft with an email from an empty request with %s",
    async (_, headers) => {
      const draft = await json(await post(staff({ email: "ivan@shop.bg" })));

      const res = await apiRequest(`/employees/${draft.id}/invite`, {
        method: "POST",
        actor: asAdmin(org),
        headers,
      });

      expect(res.status).toBe(200);
      expect((await json(res)).status).toBe("invited");
    },
  );

  it("gives access: sets the email and role, then invites", async () => {
    const s = await addStaff();
    const res = await invite(s.id, {
      email: "Ivan@Shop.bg",
      role: "org:admin",
    });

    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({
      id: s.id,
      email: "ivan@shop.bg",
      role: "org:admin",
      status: "invited",
    });
  });

  it("re-points to an existing user whose email differs only by case, keeping the membership id", async () => {
    const other = await seedOrganization(db, { slug: "other" });
    const s = await addStaff();
    const res = await invite(s.id, {
      email: other.employee.email.toUpperCase(),
    });

    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.id).toBe(s.id);
    expect(body.user.id).toBe(other.employee.userId);
    expect(
      await db.select().from(users).where(eq(users.id, s.user.id)),
    ).toHaveLength(0);
  });

  it("refuses an email that already belongs to an employee here", async () => {
    const s = await addStaff();

    expect((await invite(s.id, { email: org.employee.email })).status).toBe(
      409,
    );
  });

  it("keeps the email and stays draft when Clerk fails, and a retry works", async () => {
    const s = await addStaff();
    // The fake's setMode does not cover invitations, so reject that one call.
    clerkFake.client.organizations.createOrganizationInvitation.mockRejectedValueOnce(
      new ClerkAPIResponseError("Clerk is unavailable", {
        status: 500,
        data: [],
      }),
    );

    const failed = await invite(s.id, { email: "retry@shop.bg" });
    // sendClerkInvitation does not map upstream failures, so this surfaces as 500, not 503.
    expect(failed.status).toBe(500);

    const retry = await invite(s.id);
    expect(await json(retry)).toMatchObject({
      email: "retry@shop.bg",
      status: "invited",
    });
  });
});
