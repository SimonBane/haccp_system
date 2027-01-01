import { ORG_ROLE } from "@haccp/shared";

type Visitor = {
  userId: string | null;
  orgId?: string | null;
  orgRole?: string | null;
};

type RouteAccess =
  | "allow"
  | "sign-in"
  | "/dashboard"
  | "/no-organization"
  | "/forbidden";

export const ADMIN_PATHS: readonly string[] = [
  "/dashboard/checks",
  "/dashboard/organization",
  "/dashboard/records",
  "/dashboard/targets",
  "/records/print",
];

const SIGNED_IN_PATHS = ["/dashboard", "/records/print"];

function isUnder(path: string, roots: readonly string[]): boolean {
  return roots.some((root) => path === root || path.startsWith(`${root}/`));
}

/** `path` has no language prefix. The layouts and the API check again. */
export function routeAccess(path: string, visitor: Visitor): RouteAccess {
  if (path === "/") return visitor.userId ? "/dashboard" : "allow";
  if (!isUnder(path, SIGNED_IN_PATHS)) return "allow";
  if (!visitor.userId) return "sign-in";
  if (!visitor.orgId) return "/no-organization";
  if (isUnder(path, ADMIN_PATHS) && visitor.orgRole !== ORG_ROLE.ADMIN) {
    return "/forbidden";
  }
  return "allow";
}
