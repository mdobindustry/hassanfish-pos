import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { denyUnless, requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { manageableRoles } from "@/lib/permissions";
import { canManageUser, grantablePermissions } from "@/features/users/rules";
import { unlockUserAction } from "@/features/users/actions";
import { btn, Notice, PageHeader } from "@/components/ui";
import { UserForm } from "@/features/users/components/user-form";
import { param } from "@/lib/search-params";
import { dateTime } from "@/lib/dates";

export const metadata: Metadata = { title: "Edit user" };

export default async function EditUserPage({ params, searchParams }: PageProps<"/admin/users/[id]">) {
  const actor = await requirePermission("user.manage");
  const { id } = await params;
  const u = await db.user.findUnique({ where: { id }, include: { branches: true } });
  if (!u) notFound();
  denyUnless(canManageUser(actor, { role: u.role, branchIds: u.branches.map((b) => b.branchId) }));
  const branches = await db.branch.findMany({ where: { id: { in: actor.branchIds }, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } });
  const locked = u.lockedUntil && u.lockedUntil > new Date();
  return (
    <div className="max-w-3xl">
      <PageHeader title={u.name} back={{ href: "/admin/users", label: "Users & cashiers" }} description={`Last sign-in: ${u.lastLoginAt ? dateTime.format(u.lastLoginAt) : "never"}`} />
      {param(await searchParams, "saved") && <Notice>User created. Give them the username and temporary password; they will choose their own password at first sign-in.</Notice>}
      {locked && (
        <form action={unlockUserAction} className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <input type="hidden" name="id" value={u.id} />
          <span>Locked after too many wrong passwords.</span>
          <button className={btn("outline")}>Unlock now</button>
        </form>
      )}
      <UserForm
        values={{ id: u.id, username: u.username, name: u.name, role: u.role, isActive: u.isActive, branchIds: u.branches.map((b) => b.branchId), grants: u.grantedPermissions, revokes: u.revokedPermissions }}
        grantable={grantablePermissions(actor)}
        roles={manageableRoles(actor).includes(u.role) ? manageableRoles(actor) : [u.role]}
        branches={branches}
      />
    </div>
  );
}
