export type Identity = { userId: string | null; orgId: string | null };

/** What happened to the session since this page was loaded, in this tab or another. */
export function sessionChange(
  first: Identity,
  now: Identity,
): "signed-out" | "switched" | null {
  if (now.userId === null) return "signed-out";
  if (now.userId !== first.userId) return "switched";
  return first.orgId !== null && now.orgId !== first.orgId ? "switched" : null;
}
