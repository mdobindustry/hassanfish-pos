import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { manageableRoles } from "@/lib/permissions";
import { PageHeader } from "@/components/ui";
import { UserForm } from "@/features/users/components/user-form";
import { grantablePermissions } from "@/features/users/rules";

export const metadata: Metadata = { title: "Add user" };

export default async function NewUserPage() {
  const actor = await requirePermission("user.manage");
  const branches = await db.branch.findMany({ where: { id: { in: actor.branchIds }, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } });
  return (
    <div className="max-w-3xl">
      <PageHeader title="Add user" back={{ href: "/admin/users", label: "Users & cashiers" }} />
      <UserForm values={{ username: "", name: "", role: "CASHIER", isActive: true, branchIds: branches.length === 1 ? [branches[0].id] : [] }} roles={manageableRoles(actor)} branches={branches} grantable={grantablePermissions(actor)} />
    </div>
  );
}
