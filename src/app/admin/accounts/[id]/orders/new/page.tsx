import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser, denyUnless } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { Notice, PageHeader } from "@/components/ui";
import { OrderForm } from "@/features/accounts/components/order-form";
import { orderFormData } from "@/features/accounts/order-data";
import { accountNo, todayPkt } from "@/features/accounts/format";

export const metadata: Metadata = { title: "New account order" };
export const dynamic = "force-dynamic";

export default async function NewAccountOrderPage({ params }: PageProps<"/admin/accounts/[id]/orders/new">) {
  const user = await requireUser();
  const { id } = await params;
  const account = await db.businessAccount.findUnique({ where: { id }, select: { id: true, number: true, name: true, branchId: true, isActive: true } });
  if (!account) notFound();
  const data = await orderFormData(user);
  denyUnless(data.branches.length > 0);
  const today = todayPkt();
  return (
    <div className="max-w-6xl">
      <PageHeader title="New order" description={`${account.name} · ${accountNo(account.number)}`} back={{ href: `/admin/accounts/${account.id}`, label: account.name }} />
      {!account.isActive ? (
        <Notice tone="error">This account is inactive. Activate it before adding orders.</Notice>
      ) : (
        <OrderForm
          account={{ id: account.id, name: account.name }}
          branches={data.branches}
          catalogs={data.catalogs}
          categories={data.categories}
          today={today}
          canPay={can(user, "accounts.payment")}
          initial={{ branchId: data.branches.some((b) => b.id === account.branchId) ? account.branchId! : "", orderDate: today, extraCharges: "", extraNote: "", notes: "", lines: [] }}
        />
      )}
    </div>
  );
}
