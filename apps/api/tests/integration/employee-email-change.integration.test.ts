import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  employeeListResponseSchema,
  employeeResponseSchema,
} from "@haccp/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { organizationMemberships } from "../../src/core/db/schema/organization-memberships.js";
import { users } from "../../src/core/db/schema/users.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";
import { apiRequest, asAdmin } from "./harness/request.js";

const uniqueEmail = (name: string) =>
  `${name}-${randomUUID().slice(0, 8)}@shop.bg`;

const json = async (res: Response) =>
  employeeResponseSchema.parse(await res.json());

const send = (org: SeededOrg, path: string, method: string, body?: unknown) =>
  apiRequest(path, {
    method,
    actor: asAdmin(org),
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const addStaff = async (org: SeededOrg, over: Record<string, unknown> = {}) => {
  const res = await send(org, "/employees", "POST", {
    firstName: "Иван",
    lastName: "Петров",
    locationIds: [org.locations.main.id],
    ...over,
  });
  expect(res.status).toBe(201);
  return json(res);
};

const changeEmail = (org: SeededOrg, id: string, email: string) =>
  send(org, `/employees/${id}/profile`, "PATCH", { email });

const inviteWithEmail = (org: SeededOrg, id: string, email: string) =>
  send(org, `/employees/${id}/invite`, "POST", { email });

const userRow = async (id: string) =>
  (await db.select().from(users).where(eq(users.id, id)))[0] ?? null;

const membershipUserId = async (id: string) =>
  (
    await db
      .select({ userId: organizationMemberships.userId })
      .from(organizationMemberships)
      .where(eq(organizationMemberships.id, id))
  )[0]?.userId;

const listedEmail = async (org: SeededOrg, id: string) => {
  const list = employeeListResponseSchema.parse(
    await (await send(org, "/employees", "GET")).json(),
  );
  return list.items.find((e) => e.id === id)?.email;
};

describe("Changing an employee's email", () => {
  let orgA: SeededOrg;
  let orgB: SeededOrg;

  beforeEach(async () => {
    orgA = await seedOrganization(db, { slug: "mail-a" });
    orgB = await seedOrganization(db, { slug: "mail-b" });
  });

  // Org A attaches a draft to the user row of Org B's not-yet-signed-in employee.
  const shareOrgBDraft = async () => {
    const victimEmail = uniqueEmail("victim");
    const victim = await addStaff(orgB, { email: victimEmail });
    const shared = await addStaff(orgA, { email: victimEmail });
    expect(shared.user.id).toBe(victim.user.id);
    return { victim, victimEmail, shared };
  };

  const expectVictimUntouched = async (
    victim: { id: string; user: { id: string } },
    victimEmail: string,
  ) => {
    expect(await listedEmail(orgB, victim.id)).toBe(victimEmail);
    expect((await userRow(victim.user.id))?.email).toBe(victimEmail);
    expect(await membershipUserId(victim.id)).toBe(victim.user.id);
  };

  it.each([
    ["PATCH /profile", changeEmail],
    ["POST /invite", inviteWithEmail],
  ])(
    "gives a shared draft its own user row through %s, leaving the other tenant's row alone",
    async (_route, change) => {
      const { victim, victimEmail, shared } = await shareOrgBDraft();
      const newEmail = uniqueEmail("mine");

      const res = await change(orgA, shared.id, newEmail);

      expect(res.status).toBe(200);
      const body = await json(res);
      expect(body.id).toBe(shared.id);
      expect(body.email).toBe(newEmail);
      expect(body.user.id).not.toBe(victim.user.id);
      expect(await membershipUserId(shared.id)).toBe(body.user.id);
      expect((await userRow(body.user.id))?.email).toBe(newEmail);
      await expectVictimUntouched(victim, victimEmail);
    },
  );

  it("rewrites an exclusive draft's email in place", async () => {
    const s = await addStaff(orgA, { email: uniqueEmail("first") });
    const newEmail = uniqueEmail("second");

    const res = await changeEmail(orgA, s.id, newEmail);

    expect(res.status).toBe(200);
    expect((await json(res)).user.id).toBe(s.user.id);
    expect((await userRow(s.user.id))?.email).toBe(newEmail);
  });

  it("re-points an exclusive draft with a typo'd email at the existing user and drops its old row", async () => {
    const s = await addStaff(orgA, { email: uniqueEmail("typo") });

    const res = await changeEmail(orgA, s.id, orgB.employee.email);

    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.id).toBe(s.id);
    expect(body.user.id).toBe(orgB.employee.userId);
    expect(await userRow(s.user.id)).toBeNull();
  });

  it("refuses to move a shared draft onto another existing user's email", async () => {
    const { victim, victimEmail, shared } = await shareOrgBDraft();
    const third = await seedOrganization(db, { slug: "mail-c" });

    const res = await changeEmail(orgA, shared.id, third.employee.email);

    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe(
      "EMPLOYEE_EMAIL_EXISTS",
    );
    expect(await membershipUserId(shared.id)).toBe(victim.user.id);
    await expectVictimUntouched(victim, victimEmail);
    expect((await userRow(third.employee.userId))?.email).toBe(
      third.employee.email,
    );
  });

  it("refuses an email that belongs to a removed employee here", async () => {
    const removedEmail = uniqueEmail("removed");
    const removed = await addStaff(orgA, { email: removedEmail });
    expect(
      (await send(orgA, `/employees/${removed.id}`, "DELETE")).status,
    ).toBeLessThan(300);
    const s = await addStaff(orgA);

    const res = await inviteWithEmail(orgA, s.id, removedEmail);

    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe(
      "EMPLOYEE_EMAIL_EXISTS",
    );
  });

  it("creates staff with no email in two tenants as two distinct users", async () => {
    const a = await addStaff(orgA);
    const b = await addStaff(orgB);

    expect(a.user.id).not.toBe(b.user.id);
  });
});
