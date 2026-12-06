import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { ROLE_LABEL } from "@/lib/permissions";
import { canManageUser } from "@/features/users/rules";
import { Badge, LinkButton, Notice, PageHeader, Table, td, th } from "@/components/ui";
import { FilterPanel } from "@/components/ui/filter-panel";
import { UserStatus } from "@/features/users/components/user-status";
import { param } from "@/lib/search-params";
import { dateTime } from "@/lib/dates";

export const metadata: Metadata = { title: "Users & cashiers" };

const STATUS: Record<string, { label: string; where: Prisma.UserWhereInput }> = {
  current: { label: "Active & deactivated", where: { deletedAt: null } },
  active: { label: "Active", where: { deletedAt: null, isActive: true } },
  deactivated: { label: "Deactivated", where: { deletedAt: null, isActive: false } },
  deleted: { label: "Deleted", where: { deletedAt: { not: null } } },
  all: { label: "All", where: {} },
};

export default async function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  const actor = await requirePermission("user.manage");
  const sp = await searchParams;
  const q = (param(sp, "q") ?? "").trim();
  const status = STATUS[param(sp, "status") ?? ""] ? param(sp, "status")! : "current";
  const scope: Prisma.UserWhereInput = actor.role === "SUPER_ADMIN" ? {} : { branches: { some: { branchId: { in: actor.branchIds } } } };
  const search: Prisma.UserWhereInput = q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { username: { contains: q.toLowerCase() } }, { phone: { contains: q } }, { email: { contains: q, mode: "insensitive" } }] } : {};
  const [users, counts] = await Promise.all([
    db.user.findMany({
      where: { AND: [scope, STATUS[status].where, search] },
      orderBy: [{ isActive: "desc" }, { role: "asc" }, { name: "asc" }],
      include: { branches: { include: { branch: { select: { code: true } } } } },
    }),
    db.user.groupBy({ by: ["isActive"], where: { AND: [scope, { deletedAt: null }] }, _count: true }),
  ]);
  const deletedCount = await db.user.count({ where: { AND: [scope, { deletedAt: { not: null } }] } });
  const n = (active: boolean) => counts.find((c) => c.isActive === active)?._count ?? 0;
  const sel = "mt-1 h-10 w-full rounded-lg border border-line bg-white px-2 text-sm text-ink";
  return (
    <div className="max-w-6xl">
      <PageHeader title="Users & cashiers" description="Every person gets their own sign-in, so each sale shows who made it." actions={<LinkButton href="/admin/users/new">Add user</LinkButton>} />
      {param(sp, "deleted") && <Notice>User deleted.</Notice>}
      <p className="mb-3 flex flex-wrap gap-2 text-sm" data-testid="user-counts">
        <Badge tone="green">Active: {n(true)}</Badge>
        <Badge tone="gray">Deactivated: {n(false)}</Badge>
        <Badge tone="red">Deleted: {deletedCount}</Badge>
      </p>
      <FilterPanel active={(q ? 1 : 0) + (status !== "current" ? 1 : 0)} label="Search">
        <form role="search" aria-label="Find user" className="mb-4 grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-[1fr_220px_auto]">
          <label className="text-xs font-semibold text-muted">
            Search
            <input name="q" defaultValue={q} placeholder="Name, username, phone or email" className={sel} />
          </label>
          <label className="text-xs font-semibold text-muted">
            Status
            <select name="status" defaultValue={status} className={sel}>
              {Object.entries(STATUS).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
          </label>
          <button className="mt-auto h-10 rounded-lg bg-navy-900 px-5 text-sm font-semibold text-white hover:bg-navy-800">Search</button>
        </form>
      </FilterPanel>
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
        empty={users.length === 0 ? <p className="p-8 text-center text-sm text-muted">No users match.</p> : undefined}
      >
        {users.map((u) => {
          const editable = canManageUser(actor, { role: u.role, branchIds: u.branches.map((b) => b.branchId) });
          return (
            <tr key={u.id} className="hover:bg-offwhite">
              <td className={td}>
                {editable ? <Link href={`/admin/users/${u.id}`} className="font-semibold text-navy-900 hover:underline">{u.name}</Link> : <span className="font-semibold">{u.name}</span>}
                {u.phone && <span className="block text-xs text-muted">{u.phone}</span>}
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
                <UserStatus active={u.isActive} deletedAt={u.deletedAt} lastLoginAt={u.lastLoginAt} createdAt={u.createdAt} locked={!!u.lockedUntil && u.lockedUntil > new Date()} />
              </td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
