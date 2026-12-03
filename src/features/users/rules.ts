import { manageableRoles, type Actor, type Role } from "@/lib/permissions";

/**
 * Super Admin manages everyone. A Branch Manager manages only cashiers that work in at least one
 * of the manager's branches (assignments to other branches are kept untouched).
 */
export function canManageUser(actor: Actor, target: { role: Role; branchIds: string[] }): boolean {
  if (actor.role === "SUPER_ADMIN") return true;
  if (!manageableRoles(actor).includes(target.role)) return false;
  return target.branchIds.length === 0 || target.branchIds.some((b) => actor.branchIds.includes(b));
}
