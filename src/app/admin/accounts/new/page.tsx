import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { PageHeader } from "@/components/ui";
import { AccountForm } from "@/features/accounts/components/account-form";
import { todayPkt } from "@/features/accounts/format";

export const metadata: Metadata = { title: "Add account" };

export default async function NewAccountPage() {
  await requirePermission("accounts.manage");
  const branches = await db.branch.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <div className="max-w-3xl">
      <PageHeader title="Add hotel / restaurant" back={{ href: "/admin/accounts", label: "Accounts" }} description="A unique account number (HR-0001…) is given automatically." />
      <AccountForm
        branches={branches}
        values={{ name: "", kind: "RESTAURANT", contactName: "", phone: "", whatsapp: "", address: "", location: "", mapsUrl: "", openedOn: todayPkt(), openingBalance: "0", branchId: branches.length === 1 ? branches[0].id : "", isActive: true, notes: "" }}
      />
    </div>
  );
}
