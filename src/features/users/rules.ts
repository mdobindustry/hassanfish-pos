import { ADJUSTABLE, can, manageableRoles, rolePermissions, type Actor, type Permission, type Role } from "@/lib/permissions";

/**
 * Super Admin manages everyone. A Branch Manager manages only cashiers that work in at least one
 * of the manager's branches (assignments to other branches are kept untouched).
 */
export function canManageUser(actor: Actor, target: { role: Role; branchIds: string[] }): boolean {
  if (actor.role === "SUPER_ADMIN") return true;
  if (!manageableRoles(actor).includes(target.role)) return false;
  return target.branchIds.length === 0 || target.branchIds.some((b) => actor.branchIds.includes(b));
}

/** Permissions this actor may switch on for someone else: only ones they hold themselves. */
export function grantablePermissions(actor: Actor): Permission[] {
  return ADJUSTABLE.map((a) => a.perm).filter((p) => can(actor, p));
}

/**
 * Turns the ticked boxes into changes against the role's defaults. Boxes the actor may not grant keep
 * their previous state (a manager cannot hand out, or silently remove, what they do not control).
 */
export function permissionChanges(
  actor: Actor,
  role: Role,
  ticked: string[],
  previous: { grantedPermissions: string[]; revokedPermissions: string[] } | null,
): { ok: true; grants: string[]; revokes: string[] } | { ok: false; error: string } {
  if (role === "SUPER_ADMIN") return { ok: true, grants: [], revokes: [] };
  const known = new Set<string>(ADJUSTABLE.map((a) => a.perm));
  if (ticked.some((p) => !known.has(p))) return { ok: false, error: "Unknown permission." };
  const base = rolePermissions(role);
  const allowed = new Set(grantablePermissions(actor));
  const grants: string[] = [];
  const revokes: string[] = [];
  for (const a of ADJUSTABLE) {
    const p = a.perm;
    let on = ticked.includes(p);
    if (!allowed.has(p)) {
      // Not the actor's to change: keep what was there.
      on = previous ? (base.has(p) || previous.grantedPermissions.includes(p)) && !previous.revokedPermissions.includes(p) : base.has(p);
    }
    if (on && !base.has(p)) grants.push(p);
    if (!on && base.has(p)) revokes.push(p);
  }
  return { ok: true, grants, revokes };
}
