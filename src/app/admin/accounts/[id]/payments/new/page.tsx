import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { formatRs } from "@/lib/calculations/money";
import { PageHeader } from "@/components/ui";
import { balances } from "@/features/accounts/service";
import { accountNo, niceDay, orderNo, todayPkt } from "@/features/accounts/format";
import { PaymentForm } from "@/features/accounts/components/payment-form";
import { BalanceText } from "@/features/accounts/components/bits";

export const metadata: Metadata = { title: "Receive payment" };
export const dynamic = "force-dynamic";

export default async function NewPaymentPage({ params }: PageProps<"/admin/accounts/[id]/payments/new">) {
  await requirePermission("accounts.payment");
  const { id } = await params;
  const account = await db.businessAccount.findUnique({ where: { id }, select: { id: true, number: true, name: true } });
  if (!account) notFound();
  const [bal, orders] = await Promise.all([
    balances([id]),
    db.accountOrder.findMany({ where: { accountId: id, status: { not: "CANCELLED" } }, orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }], take: 50, select: { id: true, number: true, orderDate: true, total: true } }),
  ]);
  const balance = bal.get(id)?.balance ?? "0";
  return (
    <div className="max-w-3xl">
      <PageHeader title="Receive payment" description={`${account.name} · ${accountNo(account.number)}`} back={{ href: `/admin/accounts/${id}?tab=payments`, label: account.name }} />
      <p className="mb-4 rounded-2xl border border-line bg-white p-4 text-sm shadow-[var(--shadow-card)]">
        Current balance: <BalanceText value={balance} />
      </p>
      <PaymentForm accountId={id} today={todayPkt()} balance={balance} orders={orders.map((o) => ({ id: o.id, label: `${orderNo(o.number)} · ${niceDay(o.orderDate)} · ${formatRs(o.total.toFixed(2))}` }))} />
    </div>
  );
}
