import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { PageHeader } from "@/components/ui";
import { AccountForm } from "@/features/accounts/components/account-form";
import { accountNo, dateToDay } from "@/features/accounts/format";

export const metadata: Metadata = { title: "Edit account" };

export default async function EditAccountPage({ params }: PageProps<"/admin/accounts/[id]/edit">) {
  await requirePermission("accounts.manage");
  const { id } = await params;
  const [a, branches] = await Promise.all([
    db.businessAccount.findUnique({ where: { id }, include: { _count: { select: { orders: true, payments: true } } } }),
    db.branch.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!a) notFound();
  return (
    <div className="max-w-3xl">
      <PageHeader title={`Edit ${a.name}`} description={accountNo(a.number)} back={{ href: `/admin/accounts/${a.id}`, label: a.name }} />
      <AccountForm
        branches={branches}
        hasActivity={a._count.orders + a._count.payments > 0}
        values={{
          id: a.id,
          name: a.name,
          kind: a.kind,
          contactName: a.contactName ?? "",
          phone: a.phone ?? "",
          whatsapp: a.whatsapp ?? "",
          address: a.address ?? "",
          location: a.location ?? "",
          mapsUrl: a.mapsUrl ?? "",
          openedOn: dateToDay(a.openedOn),
          openingBalance: a.openingBalance.toFixed(2),
          branchId: a.branchId ?? "",
          isActive: a.isActive,
          notes: a.notes ?? "",
        }}
      />
    </div>
  );
}
