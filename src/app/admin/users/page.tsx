import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { ROLE_LABEL } from "@/lib/permissions";
import { canManageUser } from "@/features/users/rules";
import { ActiveBadge, Badge, LinkButton, PageHeader, Table, td, th } from "@/components/ui";
import { dateTime } from "@/lib/dates";

export const metadata: Metadata = { title: "Users & cashiers" };

export default async function UsersPage() {
  const actor = await requirePermission("user.manage");
  const users = await db.user.findMany({
    where: actor.role === "SUPER_ADMIN" ? {} : { branches: { some: { branchId: { in: actor.branchIds } } } },
    orderBy: [{ isActive: "desc" }, { role: "asc" }, { name: "asc" }],
    include: { branches: { include: { branch: { select: { code: true } } } } },
  });
  return (
    <div className="max-w-6xl">
      <PageHeader title="Users & cashiers" description="Every person gets their own sign-in, so each sale shows who made it." actions={<LinkButton href="/admin/users/new">Add user</LinkButton>} />
      <Table
        head={
          <tr>
            <th className={th}>Name</th>
            <th className={th}>Username</th>
            <th className={th}>Role</th>
            <th className={th}>Branches</th>
            <th className={th}>Last sign-in</th>
            <th className={th}>Status</th>
          </tr>
        }
      >
        {users.map((u) => {
          const editable = canManageUser(actor, { role: u.role, branchIds: u.branches.map((b) => b.branchId) });
          return (
            <tr key={u.id} className="hover:bg-offwhite">
              <td className={td}>
                {editable ? <Link href={`/admin/users/${u.id}`} className="font-semibold text-navy-900 hover:underline">{u.name}</Link> : <span className="font-semibold">{u.name}</span>}
              </td>
              <td className={`${td} font-mono text-xs`}>{u.username}</td>
              <td className={td}>
                {ROLE_LABEL[u.role]}
                {u.role !== "SUPER_ADMIN" && u.grantedPermissions.length + u.revokedPermissions.length > 0 && (
                  <span className="ms-2 align-middle">
                    <Badge tone="blue">Custom permissions</Badge>
                  </span>
                )}
              </td>
              <td className={td}>{u.role === "SUPER_ADMIN" ? "All" : u.branches.map((b) => b.branch.code).join(", ") || "—"}</td>
              <td className={`${td} text-muted`}>{u.lastLoginAt ? dateTime.format(u.lastLoginAt) : "Never"}</td>
              <td className={td}>
                {u.lockedUntil && u.lockedUntil > new Date() ? <Badge tone="red">Locked</Badge> : <ActiveBadge active={u.isActive} />}
              </td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
