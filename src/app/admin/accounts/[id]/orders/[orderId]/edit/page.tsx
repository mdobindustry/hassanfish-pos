import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireUser, denyUnless } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { PageHeader } from "@/components/ui";
import { OrderForm } from "@/features/accounts/components/order-form";
import { orderFormData } from "@/features/accounts/order-data";
import { dateToDay, orderNo, todayPkt } from "@/features/accounts/format";
import { unitText } from "@/features/inventory/units";

export const metadata: Metadata = { title: "Correct account order" };
export const dynamic = "force-dynamic";

export default async function EditAccountOrderPage({ params }: PageProps<"/admin/accounts/[id]/orders/[orderId]/edit">) {
  const user = await requireUser();
  const { id, orderId } = await params;
  const order = await db.accountOrder.findFirst({
    where: { id: orderId, accountId: id },
    include: { items: { orderBy: { sortOrder: "asc" }, include: { product: { select: { allowDecimal: true } } } }, account: { select: { id: true, name: true } }, branch: { select: { id: true, name: true } } },
  });
  if (!order) notFound();
  denyUnless(can(user, "accounts.manage") || can(user, "accounts.order", { branchId: order.branchId }));
  if (order.status === "CANCELLED") redirect(`/admin/accounts/${id}/orders/${orderId}`);
  const data = await orderFormData(user, order.branchId);
  return (
    <div className="max-w-6xl">
      <PageHeader title={`Correct ${orderNo(order.number)}`} description={order.account.name} back={{ href: `/admin/accounts/${id}/orders/${orderId}`, label: orderNo(order.number) }} />
      <OrderForm
        account={order.account}
        branches={[order.branch]}
        catalogs={data.catalogs}
        categories={data.categories}
        today={todayPkt()}
        canPay={false}
        edit={{ orderId: order.id, editCount: order.editCount, status: order.status, branchName: order.branch.name }}
        initial={{
          branchId: order.branchId,
          orderDate: dateToDay(order.orderDate),
          extraCharges: order.extraCharges.isZero() ? "" : order.extraCharges.toFixed(2),
          extraNote: order.extraNote ?? "",
          notes: order.notes ?? "",
          lines: order.items.map((i) => ({
            key: i.variantId ? `${i.productId}:${i.variantId}` : i.productId,
            productId: i.productId,
            variantId: i.variantId,
            name: i.productName,
            unit: i.unit,
            unitLabel: unitText(i.unit, i.unitLabel),
            allowDecimal: i.product.allowDecimal,
            qty: i.quantity.toFixed(3).replace(/\.?0+$/, ""),
            price: i.unitPrice.toFixed(2),
          })),
        }}
      />
    </div>
  );
}
