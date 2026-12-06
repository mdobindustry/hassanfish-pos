import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { can, type Permission } from "@/lib/permissions";
import { readSession, type SessionUser } from "./session";

/** Memoised per request. */
export const getCurrentUser = cache(readSession);

/** Pages: redirect to login when signed out, and to the password screen when a change is required. */
export async function requireUser(opts: { allowPasswordChange?: boolean } = {}): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword && !opts.allowPasswordChange) redirect("/account/password");
  return user;
}

/** Pages/actions: requires a permission (optionally branch-scoped). Others go to /denied; nothing protected runs. */
export async function requirePermission(permission: Permission, scope?: { branchId?: string | null }) {
  const user = await requireUser();
  if (!can(user, permission, scope)) redirect("/denied");
  return user;
}

/** The till: a signed-in user with a selected branch they may sell in (or take orders in). */
export async function requireTill() {
  const user = await requireUser();
  if (!user.branch) redirect("/branch");
  const b = { branchId: user.branch.id };
  if (!can(user, "pos.sell", b) && !can(user, "order.take", b)) redirect("/denied");
  return user as SessionUser & { branch: NonNullable<SessionUser["branch"]> };
}

export function denyUnless(allowed: boolean): asserts allowed {
  if (!allowed) redirect("/denied");
}
