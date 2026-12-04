import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { can } from "@/lib/permissions";
import { getSettings } from "@/features/settings/queries";
import { PageHeader, Notice } from "@/components/ui";
import { InvoiceEditor } from "@/features/invoices/components/invoice-editor";
import { editorData } from "@/features/invoices/editor-data";
import { payModeOf } from "@/features/delivery/fare";
import { dateTime } from "@/lib/dates";

export const metadata: Metadata = { title: "Edit delivery order" };

export default async function EditDeliveryPage({ params }: PageProps<"/admin/deliveries/[id]/edit">) {
  const user = await requirePermission("sales.edit");
  const { id } = await params;
  const o = await db.deliveryOrder.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } }, branch: { select: { name: true } } } });
  if (!o || !can(user, "sales.edit", { branchId: o.branchId })) notFound();
  const header = <PageHeader title={`Edit order ${o.orderNo}`} description={`${o.branch.name} · ${dateTime.format(o.createdAt)}${o.editCount ? ` · edited ${o.editCount} time(s)` : ""}`} back={{ href: `/deliveries/${o.id}`, label: "Delivery order" }} />;
  if (o.status === "CANCELLED") {
    return (
      <div className="max-w-3xl">
        {header}
        <Notice tone="error">This order is cancelled and cannot be edited.</Notice>
      </div>
    );
  }
  const [settings, data] = await Promise.all([getSettings(), editorData(o.branchId, o.items)]);
  const mode = payModeOf(o.paymentMethod, o.cashOnDelivery ? "COLLECT" : o.paymentStatus) ?? (o.cashOnDelivery ? "COD" : "CASH_PAID");
  const s = (v: string | null) => v ?? "";
  return (
    <div className="max-w-3xl">
      {header}
      <InvoiceEditor
        kind="delivery"
        id={o.id}
        docNo={o.orderNo}
        version={o.editCount}
        backHref={`/deliveries/${o.id}`}
        lines={data.lines}
        catalog={data.catalog}
        discount={o.discountTotal.isZero() ? "0" : o.discountTotal.toFixed(2)}
        tax={{ taxPercent: settings.taxPercent, rounding: settings.rounding }}
        delivery={{
          payMode: mode,
          cashReceived: o.cashOnDelivery && o.paymentStatus === "PAID",
          customer: {
            customerName: o.customerName,
            customerPhone: o.customerPhone,
            receiverPhone: s(o.receiverPhone),
            address: o.address,
            locationUrl: s(o.locationUrl),
            service: o.service,
            serviceOther: s(o.serviceOther),
            riderName: s(o.riderName),
            riderPhone: s(o.riderPhone),
            riderVehicle: s(o.riderVehicle),
            pickupAddress: s(o.pickupAddress),
            pickupLocationUrl: s(o.pickupLocationUrl),
            deliveryFare: o.deliveryFare.toFixed(2).replace(/\.00$/, ""),
            note: s(o.note),
          },
        }}
      />
    </div>
  );
}
