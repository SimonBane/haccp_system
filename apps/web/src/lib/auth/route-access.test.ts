import { ORG_ROLE } from "@haccp/shared";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ADMIN_PATHS, routeAccess } from "./route-access";

const VISITORS = {
  signedOut: { userId: null },
  noCompany: { userId: "user", orgId: null },
  staff: { userId: "user", orgId: "org", orgRole: ORG_ROLE.EMPLOYEE },
  admin: { userId: "user", orgId: "org", orgRole: ORG_ROLE.ADMIN },
};

describe("routeAccess", () => {
  it.each([
    ["/", "allow", "/dashboard", "/dashboard", "/dashboard"],
    ["/dashboard", "sign-in", "/no-organization", "allow", "allow"],
    [
      "/dashboard/records",
      "sign-in",
      "/no-organization",
      "/forbidden",
      "allow",
    ],
    [
      "/dashboard/checks/new",
      "sign-in",
      "/no-organization",
      "/forbidden",
      "allow",
    ],
    [
      "/records/print/pdf",
      "sign-in",
      "/no-organization",
      "/forbidden",
      "allow",
    ],
    ["/dashboard/nope", "sign-in", "/no-organization", "allow", "allow"],
    ["/dashboards", "allow", "allow", "allow", "allow"],
    ["/sign-in", "allow", "allow", "allow", "allow"],
  ])("%s", (path, signedOut, noCompany, staff, admin) => {
    expect({
      signedOut: routeAccess(path, VISITORS.signedOut),
      noCompany: routeAccess(path, VISITORS.noCompany),
      staff: routeAccess(path, VISITORS.staff),
      admin: routeAccess(path, VISITORS.admin),
    }).toEqual({ signedOut, noCompany, staff, admin });
  });

  it("covers every admin screen", () => {
    const folder = fileURLToPath(
      new URL(
        "../../app/[locale]/(dashboard)/dashboard/(admin)",
        import.meta.url,
      ),
    );
    const screens = readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `/dashboard/${entry.name}`);

    expect(screens.length).toBeGreaterThan(0);
    expect(ADMIN_PATHS).toEqual(expect.arrayContaining(screens));
  });
});
