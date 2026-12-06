"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db/client";
import { burnPasswordCheck, hashPassword, verifyPassword } from "@/lib/auth/password";
import { createSession, destroySession, readSession, setSessionBranch } from "@/lib/auth/session";
import { requireUser } from "@/lib/auth/guard";
import { rateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/request";
import { loginSchema, passwordSchema } from "@/lib/validation/auth";
import { writeAudit } from "@/lib/audit";
import { homePath, type Role } from "@/lib/permissions";

export type LoginState = { error?: string };

const GENERIC = "Incorrect username or password.";
const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({ username: formData.get("username"), password: formData.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC };
  const { username, password } = parsed.data;

  const ip = await getClientIp();
  const byIp = await rateLimit(`login:ip:${ip}`, 30, 15 * 60);
  if (!byIp.allowed) return { error: `Too many sign-in attempts from this device. Try again in about ${Math.ceil(byIp.retryAfterSeconds / 60)} minute(s).` };

  const user = await db.user.findUnique({ where: { username } });
  if (!user || !user.isActive) {
    await burnPasswordCheck(password);
    return { error: GENERIC };
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    const mins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
    return { error: `This account is locked after too many wrong passwords. Try again in ${mins} minute(s) or ask a manager.` };
  }
  if (!(await verifyPassword(user.passwordHash, password))) {
    const failed = user.failedLogins + 1;
    const lock = failed >= LOCK_AFTER;
    await db.user.update({
      where: { id: user.id },
      data: { failedLogins: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60000) : null },
    });
    await writeAudit({ actorId: user.id, action: lock ? "auth.locked" : "auth.login_failed", entityType: "User", entityId: user.id, metadata: { ip } });
    return { error: GENERIC };
  }

  // Pick the branch automatically when there is only one choice.
  const branches =
    user.role === "SUPER_ADMIN"
      ? await db.branch.findMany({ where: { isActive: true }, select: { id: true } })
      : (await db.userBranch.findMany({ where: { userId: user.id, branch: { isActive: true } }, select: { branchId: true } })).map((b) => ({ id: b.branchId }));
  const branchId = branches.length === 1 ? branches[0].id : null;

  await createSession(user.id, branchId);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), failedLogins: 0, lockedUntil: null } });
  await writeAudit({ actorId: user.id, action: "auth.login", entityType: "User", entityId: user.id, branchId, metadata: { ip } });

  if (user.mustChangePassword) redirect("/account/password");
  redirect(homeFor(user, !!branchId));
}

/** Admin, managers and auditors start at their dashboard; cashiers and order takers at the till. */
function homeFor(user: { id: string; role: Role; grantedPermissions?: string[]; revokedPermissions?: string[]; grants?: string[]; revokes?: string[] }, hasBranch: boolean) {
  return homePath({ id: user.id, role: user.role, branchIds: [], grants: user.grants ?? user.grantedPermissions, revokes: user.revokes ?? user.revokedPermissions }, hasBranch);
}

export async function logoutAction() {
  const user = await readSession();
  await destroySession();
  if (user) await writeAudit({ actorId: user.id, action: "auth.logout", entityType: "User", entityId: user.id, branchId: user.branch?.id });
  redirect("/login");
}

/** Chooses the branch for this session. Only assigned, active branches are accepted. */
export async function selectBranchAction(formData: FormData) {
  const user = await requireUser();
  const branchId = String(formData.get("branchId") ?? "");
  if (!user.branchIds.includes(branchId)) redirect("/branch?error=1");
  await setSessionBranch(user.sessionId, branchId);
  await writeAudit({ actorId: user.id, action: "auth.branch_select", entityType: "Branch", entityId: branchId, branchId });
  const next = String(formData.get("next") ?? "");
  redirect(next === "/admin" || next === "/pos" ? next : homePath(user, true));
}

export type PasswordState = { error?: string; ok?: boolean };

export async function changePasswordAction(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const user = await requireUser({ allowPasswordChange: true });
  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const row = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!(await verifyPassword(row.passwordHash, current))) return { error: "Current password is wrong." };
  const p = passwordSchema.safeParse(next);
  if (!p.success) return { error: p.error.issues[0]?.message };
  if (next !== confirm) return { error: "The two new passwords do not match." };
  if (next === current) return { error: "Choose a password different from the current one." };
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false } });
    // Sign out every other device of this user.
    await tx.session.deleteMany({ where: { userId: user.id, NOT: { id: user.sessionId } } });
    await tx.auditLog.create({ data: { actorId: user.id, action: "auth.password_change", entityType: "User", entityId: user.id } });
  });
  redirect(homeFor(user, !!user.branch));
}
