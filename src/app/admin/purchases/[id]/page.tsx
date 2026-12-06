import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { Card, LinkButton, Notice, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { d, formatRs } from "@/lib/calculations/money";
import { dateTime } from "@/lib/dates";
import { entityAudit, getPurchase } from "@/features/purchases/queries";
import { voidPurchaseAction } from "@/features/purchases/actions";
import { BULK_UNIT_LABEL, baseUnitOf, bulkQty, purchaseNo, toBase } from "@/features/purchases/units";
import { PurchaseStatus } from "@/features/purchases/components/views";
import { MovementTable } from "@/features/purchases/components/movement-table";
import { AuditTrail } from "@/features/purchases/components/audit-trail";
import { ReturnForm } from "@/features/purchases/components/small-forms";
import { PrintPageButton } from "@/features/inventory/components/print-page-button";

export const metadata: Metadata = { title: "Bulk purchase" };

export default async function PurchasePage({ params, searchParams }: PageProps<"/admin/purchases/[id]">) {
  const user = await requirePermission("purchase.view");
  const { id } = await params;
  const sp = await searchParams;
  const [p, audit] = await Promise.all([getPurchase(id), entityAudit("BulkPurchase", id)]);
  if (!p) notFound();
  const manage = can(user, "purchase.manage") && !p.voidedAt;
  const left = d(p.quantity.toString()).minus(p.returnedQty.toString());
  const base = baseUnitOf(p.unit);
  const net = d(p.grandTotal.toString()).minus(p.returnedAmount.toString());
  const no = purchaseNo(p.number);
  const row = (label: string, value: React.ReactNode, testId?: string) => (
    <div className="flex justify-between gap-3 border-b border-line py-2 last:border-0">
      <dt className="text-muted">{label}</dt>
      <dd className="text-end font-semibold tabular-nums" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
  return (
    <div className="max-w-4xl">
      <PageHeader title={`${no} — ${p.item.name}`} back={{ href: "/admin/purchases/history", label: "Purchase history" }} actions={<PrintPageButton />} />
      {sp.saved && <Notice>Correction saved.</Notice>}
      {p.voidedAt && (
        <Notice tone="error">
          Cancelled on {dateTime.format(p.voidedAt)} — {p.voidReason}. It stays on record but no longer counts in stock or totals.
        </Notice>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Purchase" actions={<PurchaseStatus p={p} />}>
          <dl className="text-sm" data-testid="purchase-details">
            {row("Purchase no.", no)}
            {row("Date & time", dateTime.format(p.purchasedAt))}
            {row("Item", <Link href={`/admin/purchases/items/${p.item.id}`} className="hover:underline">{p.item.name}</Link>)}
            {row("Supplier / Mandi", p.supplier ?? "—")}
            {row("Quantity", <>{bulkQty(p.quantity.toString(), p.unit)}{p.unit !== base && <span className="font-normal text-muted"> = {bulkQty(p.baseQuantity.toString(), base)}</span>}</>, "purchase-qty")}
            {row(`Rate per ${BULK_UNIT_LABEL[p.unit]}`, formatRs(p.rate.toString()))}
            {row("Subtotal", formatRs(p.subtotal.toString()))}
            {row("Additional expenses", formatRs(p.expenses.toString()))}
            {row("Grand total", <span className="text-lg">{formatRs(p.grandTotal.toString())}</span>, "purchase-total")}
            {d(p.returnedQty.toString()).greaterThan(0) && row("Returned to supplier", `${bulkQty(p.returnedQty.toString(), p.unit)} · ${formatRs(p.returnedAmount.toString())} back`)}
            {d(p.returnedQty.toString()).greaterThan(0) && row("Net cost", formatRs(net.toFixed(2)))}
            {row("Recorded by", `${p.createdBy.name} · ${dateTime.format(p.createdAt)}`)}
            {p.notes && row("Notes", p.notes)}
          </dl>
        </Card>
        <div className="space-y-4">
          {manage && (
            <Card title="Change this purchase" description="Every change is kept in the history below with who made it and why.">
              <div className="flex flex-wrap gap-2 print:hidden">
                <LinkButton href={`/admin/purchases/${p.id}/edit`} variant="outline">
                  Correct details
                </LinkButton>
                {left.greaterThan(0) && <ReturnForm id={p.id} editCount={p.editCount} unit={p.unit} maxQty={left.toString()} />}
                <ConfirmButton
                  label="Cancel purchase"
                  title={`Cancel ${no}?`}
                  message={
                    <>
                      <p>Use this only if the purchase was entered by mistake. It stays on record as <b>Cancelled</b>.</p>
                      <p>
                        {bulkQty(toBase(left, p.unit), base)} will be taken out of {p.item.name} raw stock. If part of it was already issued, cancel those issues first or record a correction instead.
                      </p>
                    </>
                  }
                  confirmLabel="Cancel purchase"
                  reason="Reason"
                  danger
                  variant="danger"
                  testId="void-purchase"
                  run={voidPurchaseAction.bind(null, p.id)}
                />
              </div>
            </Card>
          )}
          <Card title="History">
            <AuditTrail entries={audit} />
          </Card>
        </div>
      </div>
      <section className="mt-6">
        <h2 className="mb-2 text-lg font-bold text-navy-900">Raw stock movements from this purchase</h2>
        <MovementTable rows={p.movements} unit={p.item.unit} showRef={false} />
      </section>
    </div>
  );
}
