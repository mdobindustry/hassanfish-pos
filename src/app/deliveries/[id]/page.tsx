import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { getDeliveryForUser } from "@/features/delivery/queries";
import { getSettings } from "@/features/settings/queries";
import { DeliveryControls } from "@/features/delivery/components/delivery-controls";
import { riderText } from "@/features/delivery/rider-text";
import { payTone, statusTone } from "@/features/delivery/components/delivery-table";
import { METHOD_LABEL, PAY_STATUS_LABEL, serviceName, STATUS_LABEL } from "@/features/delivery/schema";
import type { SlipData } from "@/features/printing/receipt-text";
import { Badge } from "@/components/ui";
import { formatQty, formatRs } from "@/lib/calculations/money";
import { dateTime } from "@/lib/dates";
import { UNIT_LABEL } from "@/features/catalog/schema";
import { EditHistory } from "@/features/invoices/history";

export const metadata: Metadata = { title: "Delivery order" };

const waLink = (phone: string) => {
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("0")) d = `92${d.slice(1)}`;
  return `https://wa.me/${d}`;
};

function Item({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="py-2">
      <dt className="text-xs font-bold tracking-wider text-muted uppercase">{k}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

export default async function DeliveryPage({ params, searchParams }: PageProps<"/deliveries/[id]">) {
  const user = await requirePermission("delivery.view");
  const { id } = await params;
  const edited = (await searchParams).edited;
  const [o, settings] = await Promise.all([getDeliveryForUser(user, id), getSettings()]);
  if (!o) notFound();
  const rs = (v: { toString(): string }) => formatRs(v.toString(), { symbol: false });
  const unit = (i: (typeof o.items)[number]) => (i.unit === "CUSTOM" ? ` ${i.unitLabel ?? ""}` : UNIT_LABEL[i.unit]);
  const slip: SlipData = {
    storeName: settings.storeName,
    branchName: o.branch.name,
    branchAddress: o.branch.address,
    branchPhone: o.branch.phone,
    orderNo: o.editCount ? `${o.orderNo} (rev ${o.editCount})` : o.orderNo,
    dateTime: dateTime.format(o.createdAt),
    service: serviceName(o.service, o.serviceOther),
    riderName: o.riderName,
    riderPhone: o.riderPhone,
    riderVehicle: o.riderVehicle,
    pickupAddress: o.pickupAddress ?? o.branch.address,
    pickupLocationUrl: o.pickupLocationUrl ?? o.branch.pickupLocationUrl,
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    receiverPhone: o.receiverPhone,
    address: o.address,
    locationUrl: o.locationUrl,
    items: o.items.map((i) => ({ name: i.name, qty: formatQty(i.quantity.toString()), unit: unit(i), amount: rs(i.lineTotal) })),
    total: rs(o.grandTotal),
    paymentStatus: o.paymentStatus,
    paymentMethod: o.cashOnDelivery ? "Cash on Delivery" : METHOD_LABEL[o.paymentMethod],
    cod: o.cashOnDelivery,
    deliveryFare: rs(o.deliveryFare),
    collect: rs(o.collectAmount),
    note: o.note,
  };
  const text = riderText({ ...o, storeName: settings.storeName, branchName: o.branch.name, pickupAddress: slip.pickupAddress, pickupLocationUrl: slip.pickupLocationUrl ?? null, total: slip.total, paymentMethodLabel: slip.paymentMethod, cod: slip.cod, fare: slip.deliveryFare, collect: slip.collect });
  const back = user.branch && user.branchIds.includes(o.branchId) ? "/deliveries" : "/admin/deliveries";
  return (
    <main className="mx-auto max-w-5xl px-4 py-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href={back} className="text-sm font-semibold text-navy-900 hover:underline">
          ← Delivery orders
        </Link>
        <Link href="/pos" className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white">Till</Link>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-2xl font-bold text-navy-900">{o.orderNo}</h1>
        <Badge tone={statusTone[o.status]}>{STATUS_LABEL[o.status]}</Badge>
        <Badge tone={payTone[o.paymentStatus]}>{PAY_STATUS_LABEL[o.paymentStatus]}</Badge>
        {o.editCount > 0 && <Badge tone="gray">Edited {o.editCount}×</Badge>}
        {o.status !== "CANCELLED" && can(user, "sales.edit", { branchId: o.branchId }) && (
          <Link href={`/admin/deliveries/${o.id}/edit`} className="ms-auto rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-semibold text-navy-900 hover:border-navy-700" data-testid="edit-order">
            Edit order
          </Link>
        )}
      </div>
      {edited && (
        <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Order {o.orderNo} updated (edit {String(edited)}). Totals, rider amount and branch stock were adjusted. Print the new slip from the panel.
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-5">
          <section className="rounded-2xl border border-line bg-white p-5">
            <dl className="grid gap-x-6 sm:grid-cols-2">
              <Item k="Customer">{o.customerName || "—"}</Item>
              <Item k="Phone">
                <a href={`tel:${o.customerPhone.replace(/[^\d+]/g, "")}`} className="font-semibold text-navy-900 underline">{o.customerPhone}</a>{" "}
                <a href={waLink(o.customerPhone)} target="_blank" rel="noopener noreferrer" className="text-sm text-emerald-700 underline">WhatsApp</a>
              </Item>
              {o.receiverPhone && (
                <Item k="Receiver phone">
                  <a href={`tel:${o.receiverPhone.replace(/[^\d+]/g, "")}`} className="font-semibold text-navy-900 underline">{o.receiverPhone}</a>
                </Item>
              )}
              <Item k="Service">{serviceName(o.service, o.serviceOther)}</Item>
              <Item k="Rider">
                {o.riderName || o.riderPhone || o.riderVehicle ? (
                  <>
                    {o.riderName && <span>{o.riderName} </span>}
                    {o.riderPhone && <a href={`tel:${o.riderPhone.replace(/[^\d+]/g, "")}`} className="font-semibold text-navy-900 underline">{o.riderPhone}</a>}
                    {o.riderVehicle && <span className="ms-2 rounded bg-navy-100 px-1.5 py-0.5 font-mono text-sm font-bold">Bike {o.riderVehicle}</span>}
                  </>
                ) : (
                  <span className="text-muted">Not added yet</span>
                )}
              </Item>
              {(slip.pickupAddress || slip.pickupLocationUrl) && (
                <div className="sm:col-span-2">
                  <Item k="Pickup from">
                    {slip.pickupAddress}
                    {slip.pickupLocationUrl && (
                      <a href={slip.pickupLocationUrl} target="_blank" rel="noopener noreferrer" className="block break-all font-semibold text-navy-900 underline">{slip.pickupLocationUrl}</a>
                    )}
                  </Item>
                </div>
              )}
              <div className="sm:col-span-2">
                <Item k="Delivery address">{o.address || "— (not given)"}</Item>
              </div>
              <div className="sm:col-span-2">
                <Item k="Location">
                  {o.locationUrl ? (
                    <a href={o.locationUrl} target="_blank" rel="noopener noreferrer" className="break-all font-semibold text-navy-900 underline">{o.locationUrl}</a>
                  ) : (
                    <span className="text-muted">No link</span>
                  )}
                </Item>
              </div>
              <Item k="Payment">
                {o.cashOnDelivery ? "Cash on delivery" : METHOD_LABEL[o.paymentMethod]} · {o.cashOnDelivery && o.paymentStatus === "PAID" ? "Cash received" : PAY_STATUS_LABEL[o.paymentStatus]}
              </Item>
              <Item k="Rider collects">
                <span className="text-lg font-extrabold tabular-nums">{formatRs(o.collectAmount.toString())}</span>
                <span className="block text-xs text-muted">
                  {o.cashOnDelivery ? `Order ${formatRs(o.grandTotal.toString())} + fare ${formatRs(o.deliveryFare.toString())}` : `Delivery fare only · order ${formatRs(o.grandTotal.toString())} already paid`}
                </span>
              </Item>
              <Item k="Taken by">{o.createdBy.name} · {dateTime.format(o.createdAt)}</Item>
              {o.dispatchedAt && <Item k="Handed to rider">{dateTime.format(o.dispatchedAt)}</Item>}
              {o.deliveredAt && <Item k="Delivered">{dateTime.format(o.deliveredAt)}</Item>}
              {o.cancelledAt && <Item k="Cancelled">{dateTime.format(o.cancelledAt)}</Item>}
              {o.note && <div className="sm:col-span-2"><Item k="Note">{o.note}</Item></div>}
              <Item k="Slip printed">{o.slipPrintCount} time(s)</Item>
            </dl>
          </section>
          <section className="overflow-hidden rounded-2xl border border-line bg-white">
            <table className="w-full text-sm">
              <thead className="bg-offwhite text-left text-xs font-semibold tracking-wide text-muted uppercase">
                <tr>
                  <th className="px-4 py-2">Item</th>
                  <th className="px-4 py-2 text-end">Qty</th>
                  <th className="px-4 py-2 text-end">Rate</th>
                  <th className="px-4 py-2 text-end">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {o.items.map((i) => (
                  <tr key={i.id}>
                    <td className="px-4 py-2">{i.name}</td>
                    <td className="px-4 py-2 text-end tabular-nums">{formatQty(i.quantity.toString())}{unit(i)}</td>
                    <td className="px-4 py-2 text-end tabular-nums">{rs(i.unitPrice)}</td>
                    <td className="px-4 py-2 text-end font-semibold tabular-nums">{rs(i.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-line text-sm">
                {!o.discountTotal.isZero() && <tr><td colSpan={3} className="px-4 py-1 text-end text-muted">Discount</td><td className="px-4 py-1 text-end">-{rs(o.discountTotal)}</td></tr>}
                {!o.taxTotal.isZero() && <tr><td colSpan={3} className="px-4 py-1 text-end text-muted">{settings.taxLabel}</td><td className="px-4 py-1 text-end">{rs(o.taxTotal)}</td></tr>}
                {!o.rounding.isZero() && <tr><td colSpan={3} className="px-4 py-1 text-end text-muted">Rounding</td><td className="px-4 py-1 text-end">{rs(o.rounding)}</td></tr>}
                <tr><td colSpan={3} className="px-4 py-2 text-end font-bold">Product total</td><td className="px-4 py-2 text-end text-lg font-extrabold tabular-nums">{formatRs(o.grandTotal.toString())}</td></tr>
                <tr><td colSpan={3} className="px-4 py-1 text-end text-muted">Delivery fare (to rider)</td><td className="px-4 py-1 text-end tabular-nums">{rs(o.deliveryFare)}</td></tr>
              </tfoot>
            </table>
          </section>
        </div>
        <DeliveryControls
          order={{ id: o.id, status: o.status, paymentStatus: o.paymentStatus, cashOnDelivery: o.cashOnDelivery, riderName: o.riderName ?? "", riderPhone: o.riderPhone ?? "", riderVehicle: o.riderVehicle ?? "", service: o.service, serviceOther: o.serviceOther ?? "" }}
          slip={slip}
          riderText={text}
          canUpdate={can(user, "delivery.update", { branchId: o.branchId })}
        />
      </div>
      <EditHistory where={{ deliveryOrderId: o.id }} />
    </main>
  );
}
