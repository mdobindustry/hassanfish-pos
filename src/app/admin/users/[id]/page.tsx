import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { denyUnless, requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { manageableRoles, ROLE_LABEL } from "@/lib/permissions";
import { canManageUser, grantablePermissions } from "@/features/users/rules";
import { unlockUserAction } from "@/features/users/actions";
import { userHistory } from "@/features/users/history";
import { Badge, btn, Card, Notice, PageHeader } from "@/components/ui";
import { UserForm } from "@/features/users/components/user-form";
import { UserActions } from "@/features/users/components/user-actions";
import { UserStatus } from "@/features/users/components/user-status";
import { param } from "@/lib/search-params";
import { dateTime } from "@/lib/dates";

export const metadata: Metadata = { title: "User details" };

function Info({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-muted">{k}</dt>
      <dd className="mt-0.5 font-semibold break-words text-ink">{v}</dd>
    </div>
  );
}

export default async function EditUserPage({ params, searchParams }: PageProps<"/admin/users/[id]">) {
  const actor = await requirePermission("user.manage");
  const { id } = await params;
  const u = await db.user.findUnique({ where: { id }, include: { branches: { include: { branch: { select: { code: true, name: true } } } } } });
  if (!u) notFound();
  denyUnless(canManageUser(actor, { role: u.role, branchIds: u.branches.map((b) => b.branchId) }));
  const [branches, h] = await Promise.all([
    db.branch.findMany({ where: { id: { in: actor.branchIds }, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    userHistory(u.id),
  ]);
  const locked = u.lockedUntil && u.lockedUntil > new Date();
  const sp = await searchParams;
  return (
    <div className="max-w-3xl">
      <PageHeader title={u.name} back={{ href: "/admin/users", label: "Users & cashiers" }} description={`@${u.username} · ${ROLE_LABEL[u.role]}`} />
      {param(sp, "saved") && <Notice>User created. Give them the username and temporary password; they will choose their own password at first sign-in.</Notice>}
      {u.deletedAt && (
        <Notice tone="error">
          Deleted on {dateTime.format(u.deletedAt)}. The user cannot sign in. Their bills, orders and payments are kept and still show their name.
        </Notice>
      )}
      {locked && (
        <form action={unlockUserAction} className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <input type="hidden" name="id" value={u.id} />
          <span>Locked after too many wrong passwords.</span>
          <button className={btn("outline")}>Unlock now</button>
        </form>
      )}
      <Card title="Details" actions={<UserStatus active={u.isActive} deletedAt={u.deletedAt} lastLoginAt={u.lastLoginAt} createdAt={u.createdAt} locked={!!locked} />}>
        <dl className="grid gap-4 sm:grid-cols-3" data-testid="user-details">
          <Info k="Role" v={ROLE_LABEL[u.role]} />
          <Info k="Phone" v={u.phone ?? "—"} />
          <Info k="Email" v={u.email ?? "—"} />
          <Info k="Branches" v={u.role === "SUPER_ADMIN" ? "All" : u.branches.map((b) => b.branch.name).join(", ") || "—"} />
          <Info k="Last sign-in" v={u.lastLoginAt ? dateTime.format(u.lastLoginAt) : "Never"} />
          <Info k="Added" v={dateTime.format(u.createdAt)} />
        </dl>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4 text-sm" data-testid="user-history">
          <Badge tone="gray">Bills: {h.sales}</Badge>
          <Badge tone="gray">Delivery orders: {h.deliveries}</Badge>
          <Badge tone="gray">Hotel orders: {h.accountOrders}</Badge>
          <Badge tone="gray">Payments received: {h.accountPayments}</Badge>
          <Badge tone="gray">Bulk purchases: {h.purchases}</Badge>
          <Badge tone="gray">Orders sent: {h.tickets}</Badge>
        </div>
        <div className="mt-4 border-t border-line pt-4">
          <UserActions id={u.id} name={u.name} active={u.isActive} deleted={!!u.deletedAt} self={u.id === actor.id} hasHistory={h.total > 0} />
        </div>
      </Card>
      {!u.deletedAt && (
        <>
          <h2 className="mt-6 mb-3 text-lg font-bold text-navy-900">Edit user</h2>
          <UserForm
            values={{ id: u.id, username: u.username, name: u.name, phone: u.phone, email: u.email, role: u.role, isActive: u.isActive, branchIds: u.branches.map((b) => b.branchId), grants: u.grantedPermissions, revokes: u.revokedPermissions }}
            grantable={grantablePermissions(actor)}
            roles={manageableRoles(actor).includes(u.role) ? manageableRoles(actor) : [u.role]}
            branches={branches}
          />
        </>
      )}
    </div>
  );
}
