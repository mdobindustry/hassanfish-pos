import "server-only";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import type { Role } from "@/lib/permissions";
import { generateToken, hashToken } from "./tokens";

export const SESSION_COOKIE = "hfs_pos_session";
/**
 * Sliding session: valid while the device is used; expires after 24 h without any request.
 * The database row is the authority. The cookie itself lives longer (it cannot be refreshed while a
 * page renders), so an active till is never signed out mid-shift; sign-out and deactivation still end
 * the session immediately on the server.
 */
const SESSION_TTL_MS = 1000 * 60 * 60 * 24;
const RENEW_THRESHOLD_MS = 1000 * 60 * 60 * 20; // extend when less than 20 h remain (at most every ~4 h)
const COOKIE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30;

export async function createSession(userId: string, branchId: string | null) {
  const token = generateToken();
  const h = await headers();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      branchId,
      expiresAt,
      ipAddress: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
    },
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(Date.now() + COOKIE_MAX_AGE_MS),
  });
}

export type SessionUser = {
  id: string;
  sessionId: string;
  username: string;
  name: string;
  role: Role;
  mustChangePassword: boolean;
  /** Branches assigned to the user (Super Admin: every active branch). */
  branchIds: string[];
  /** Branch selected for this session (till/branch context), if any. */
  branch: { id: string; code: string; name: string; city: string } | null;
  /** Per-user permission changes made by the admin (enforced by `can`). */
  grants: string[];
  revokes: string[];
};

/** Validates the session cookie against the database. Null if absent, expired or the user is inactive. */
export async function readSession(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      user: { include: { branches: { where: { branch: { isActive: true } }, select: { branchId: true } } } },
      branch: { select: { id: true, code: true, name: true, city: true, isActive: true } },
    },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() < Date.now() || !session.user.isActive) {
    await db.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  if (session.expiresAt.getTime() - Date.now() < RENEW_THRESHOLD_MS) {
    await db.session.update({ where: { id: session.id }, data: { expiresAt: new Date(Date.now() + SESSION_TTL_MS) } }).catch(() => {});
  }
  const { user } = session;
  const branchIds =
    user.role === "SUPER_ADMIN"
      ? (await db.branch.findMany({ where: { isActive: true }, select: { id: true } })).map((b) => b.id)
      : user.branches.map((b) => b.branchId);
  // A branch that was deactivated or unassigned since login is dropped from the session context.
  const branch = session.branch && session.branch.isActive && branchIds.includes(session.branch.id) ? session.branch : null;
  return {
    id: user.id,
    sessionId: session.id,
    username: user.username,
    name: user.name,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
    branchIds,
    branch: branch && { id: branch.id, code: branch.code, name: branch.name, city: branch.city },
    grants: user.grantedPermissions ?? [],
    revokes: user.revokedPermissions ?? [],
  };
}

export async function setSessionBranch(sessionId: string, branchId: string | null) {
  await db.session.update({ where: { id: sessionId }, data: { branchId } });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  jar.delete(SESSION_COOKIE);
}

export async function destroyAllSessionsForUser(userId: string) {
  await db.session.deleteMany({ where: { userId } });
}
