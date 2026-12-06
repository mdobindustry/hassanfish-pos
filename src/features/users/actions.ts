"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { requirePermission } from "@/lib/auth/guard";
import { hashPassword } from "@/lib/auth/password";
import { destroyAllSessionsForUser } from "@/lib/auth/session";
import { writeAudit } from "@/lib/audit";
import { manageableRoles, type Role } from "@/lib/permissions";
import { passwordSchema, usernameSchema } from "@/lib/validation/auth";
import { fieldErrorsFrom, type FormState } from "@/lib/form-state";
import { canManageUser, permissionChanges } from "./rules";
import { userHistory } from "./history";

const userSchema = z.object({
  id: z.string().optional(),
  username: usernameSchema,
  name: z.string().trim().min(2, "Enter the full name").max(80),
  role: z.enum(["SUPER_ADMIN", "BRANCH_MANAGER", "CASHIER", "AUDITOR", "ORDER_TAKER"]),
  perms: z.array(z.string()).max(40),
  isActive: z.boolean(),
  branchIds: z.array(z.string()).max(50),
  password: z.string().optional(),
  phone: z
    .string()
    .trim()
    .max(30)
    .refine((v) => v === "" || /^[+\d][\d\s-]{6,24}$/.test(v), "Enter a phone number like 0300 1234567")
    .transform((v) => v || null),
  email: z
    .string()
    .trim()
    .max(120)
    .refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address")
    .transform((v) => v || null),
});

export async function saveUserAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const actor = await requirePermission("user.manage");
  const parsed = userSchema.safeParse({
    id: String(fd.get("id") ?? "") || undefined,
    username: fd.get("username") ?? "",
    name: fd.get("name") ?? "",
    role: fd.get("role"),
    isActive: fd.get("isActive") === "on",
    branchIds: fd.getAll("branchIds").map(String),
    password: String(fd.get("password") ?? "") || undefined,
    perms: fd.getAll("perms").map(String),
    phone: String(fd.get("phone") ?? ""),
    email: String(fd.get("email") ?? ""),
  });
  if (!parsed.success) return { error: "Please fix the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const d = parsed.data;
  const fieldErrors: Record<string, string> = {};

  if (!manageableRoles(actor).includes(d.role as Role)) fieldErrors.role = "You cannot give this role";
  // Only branches the actor manages (Super Admin: all active branches) can be assigned.
  const allowedBranches = new Set(actor.branchIds);
  if (d.branchIds.some((b) => !allowedBranches.has(b))) fieldErrors.branchIds = "You can only assign your own branches";
  if ((d.role === "CASHIER" || d.role === "BRANCH_MANAGER" || d.role === "ORDER_TAKER") && d.branchIds.length === 0) fieldErrors.branchIds = "Assign at least one branch";

  const taken = await db.user.findFirst({ where: { username: d.username, NOT: d.id ? { id: d.id } : undefined }, select: { id: true } });
  if (taken) fieldErrors.username = "This username is already used";

  if (!d.id) {
    const p = passwordSchema.safeParse(d.password ?? "");
    if (!p.success) fieldErrors.password = p.error.issues[0]?.message ?? "Set a temporary password";
  } else if (d.password) {
    const p = passwordSchema.safeParse(d.password);
    if (!p.success) fieldErrors.password = p.error.issues[0]?.message ?? "Invalid password";
  }
  if (Object.keys(fieldErrors).length) return { error: "Please fix the highlighted fields.", fieldErrors };

  // Per-user permissions: stored as changes against the role. Nobody can hand out what they do not have.
  const previous = d.id ? await db.user.findUnique({ where: { id: d.id }, select: { role: true, grantedPermissions: true, revokedPermissions: true } }) : null;
  const perm = permissionChanges(actor, d.role as Role, d.perms, previous && previous.role === d.role ? previous : null);
  if (!perm.ok) return { error: perm.error };

  if (d.id) {
    const target = await db.user.findUnique({ where: { id: d.id }, include: { branches: true } });
    if (!target) return { error: "User not found." };
    if (target.deletedAt) return { error: "This user was deleted. Restore the user first." };
    if (!canManageUser(actor, { role: target.role, branchIds: target.branches.map((b) => b.branchId) })) redirect("/denied");
    if (target.id === actor.id && (!d.isActive || d.role !== target.role)) return { error: "You cannot deactivate yourself or change your own role." };
    if (target.role === "SUPER_ADMIN" && (d.role !== "SUPER_ADMIN" || !d.isActive)) {
      const others = await db.user.count({ where: { role: "SUPER_ADMIN", isActive: true, NOT: { id: target.id } } });
      if (others === 0) return { error: "Keep at least one active Super Admin." };
    }
    // A manager editing a cashier keeps the cashier's assignments to branches the manager does not run.
    const keep = target.branches.map((b) => b.branchId).filter((b) => !allowedBranches.has(b));
    const branchIds = [...new Set([...keep, ...d.branchIds])];
    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: d.id },
        data: {
          username: d.username,
          name: d.name,
          phone: d.phone,
          email: d.email,
          role: d.role,
          isActive: d.isActive,
          grantedPermissions: perm.grants,
          revokedPermissions: perm.revokes,
          ...(d.password && { passwordHash: await hashPassword(d.password), mustChangePassword: true, failedLogins: 0, lockedUntil: null }),
        },
      });
      await tx.userBranch.deleteMany({ where: { userId: d.id! } });
      if (branchIds.length) await tx.userBranch.createMany({ data: branchIds.map((branchId) => ({ userId: d.id!, branchId })) });
      await writeAudit(
        { actorId: actor.id, action: d.password ? "user.update_password_reset" : "user.update", entityType: "User", entityId: d.id, metadata: { role: d.role, active: d.isActive, branches: branchIds.length, granted: perm.grants, revoked: perm.revokes } },
        tx,
      );
    });
    // Role, branch or password changes take effect immediately: sign the user out everywhere.
    if (d.password || !d.isActive || d.role !== target.role || branchIds.sort().join() !== target.branches.map((b) => b.branchId).sort().join()) {
      if (target.id !== actor.id) await destroyAllSessionsForUser(target.id);
    }
    revalidatePath("/admin/users");
    return { ok: true, message: d.password ? "Saved. The user must choose a new password at next sign-in." : "Saved." };
  }

  const created = await db.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: {
        username: d.username,
        name: d.name,
        phone: d.phone,
        email: d.email,
        role: d.role,
        isActive: d.isActive,
        grantedPermissions: perm.grants,
        revokedPermissions: perm.revokes,
        passwordHash: await hashPassword(d.password!),
        mustChangePassword: true,
        branches: { create: d.branchIds.map((branchId) => ({ branchId })) },
      },
    });
    await writeAudit({ actorId: actor.id, action: "user.create", entityType: "User", entityId: u.id, metadata: { role: d.role, branches: d.branchIds.length, granted: perm.grants, revoked: perm.revokes } }, tx);
    return u;
  });
  revalidatePath("/admin/users");
  redirect(`/admin/users/${created.id}?saved=1`);
}

export async function unlockUserAction(fd: FormData) {
  const actor = await requirePermission("user.manage");
  const id = String(fd.get("id") ?? "");
  const target = await db.user.findUnique({ where: { id }, include: { branches: true } });
  if (!target || !canManageUser(actor, { role: target.role, branchIds: target.branches.map((b) => b.branchId) })) redirect("/denied");
  await db.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null } });
  await writeAudit({ actorId: actor.id, action: "user.unlock", entityType: "User", entityId: id });
  revalidatePath(`/admin/users/${id}`);
}

type ActionResult = { ok: boolean; error?: string; message?: string; redirectTo?: string };

async function loadManaged(id: string) {
  const actor = await requirePermission("user.manage");
  const target = await db.user.findUnique({ where: { id }, include: { branches: true } });
  if (!target || !canManageUser(actor, { role: target.role, branchIds: target.branches.map((b) => b.branchId) })) return { actor, target: null };
  return { actor, target };
}

async function lastSuperAdmin(id: string) {
  return (await db.user.count({ where: { role: "SUPER_ADMIN", isActive: true, deletedAt: null, NOT: { id } } })) === 0;
}

/** Quick Activate / Deactivate. Deactivated users cannot sign in; everything they did stays. */
export async function setUserActiveAction(id: string, active: boolean): Promise<ActionResult> {
  const { actor, target } = await loadManaged(id);
  if (!target) return { ok: false, error: "User not found or not yours to manage." };
  if (target.deletedAt) return { ok: false, error: "Restore the user first." };
  if (target.id === actor.id) return { ok: false, error: "You cannot deactivate yourself." };
  if (!active && target.role === "SUPER_ADMIN" && (await lastSuperAdmin(target.id))) return { ok: false, error: "Keep at least one active Super Admin." };
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { isActive: active, ...(active && { failedLogins: 0, lockedUntil: null }) } });
    await writeAudit({ actorId: actor.id, action: active ? "user.activate" : "user.deactivate", entityType: "User", entityId: id }, tx);
  });
  if (!active) await destroyAllSessionsForUser(id);
  revalidatePath("/admin/users");
  return { ok: true, message: active ? "User activated." : "User deactivated. They are signed out and cannot sign in." };
}

/**
 * Delete a user. A user with any history (bills, orders, payments, stock moves, log entries) is not
 * removed: they are deactivated and marked deleted, so every record keeps showing who made it.
 * Only a user who never did anything is removed for good.
 */
export async function deleteUserAction(id: string): Promise<ActionResult> {
  const { actor, target } = await loadManaged(id);
  if (!target) return { ok: false, error: "User not found or not yours to manage." };
  if (target.id === actor.id) return { ok: false, error: "You cannot delete yourself." };
  if (target.role === "SUPER_ADMIN" && (await lastSuperAdmin(target.id))) return { ok: false, error: "Keep at least one active Super Admin." };
  const h = await userHistory(id);
  if (h.total === 0) {
    await db.$transaction(async (tx) => {
      await tx.user.delete({ where: { id } });
      await writeAudit({ actorId: actor.id, action: "user.delete", entityType: "User", entityId: id, metadata: { username: target.username, name: target.name, permanent: true } }, tx);
    });
    revalidatePath("/admin/users");
    return { ok: true, message: "User deleted.", redirectTo: "/admin/users?deleted=1" };
  }
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
    await writeAudit({ actorId: actor.id, action: "user.delete", entityType: "User", entityId: id, metadata: { username: target.username, name: target.name, permanent: false, history: h.total } }, tx);
  });
  await destroyAllSessionsForUser(id);
  revalidatePath("/admin/users");
  return { ok: true, message: "User deleted from the active list. Their history is kept.", redirectTo: `/admin/users/${id}` };
}

/** Brings a deleted user back (still deactivated: activate when they should sign in again). */
export async function restoreUserAction(id: string): Promise<ActionResult> {
  const { actor, target } = await loadManaged(id);
  if (!target) return { ok: false, error: "User not found or not yours to manage." };
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { deletedAt: null } });
    await writeAudit({ actorId: actor.id, action: "user.restore", entityType: "User", entityId: id }, tx);
  });
  revalidatePath("/admin/users");
  return { ok: true, message: "User restored. Activate them when they should sign in again." };
}
