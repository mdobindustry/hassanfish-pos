import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { can } from "@/lib/permissions";
import { getSettings } from "@/features/settings/queries";
import { PageHeader, Notice } from "@/components/ui";
import { InvoiceEditor } from "@/features/invoices/components/invoice-editor";
import { editorData } from "@/features/invoices/editor-data";
import { dateTime } from "@/lib/dates";
import type { PaymentMethodKey } from "@/lib/payment-methods";

export const metadata: Metadata = { title: "Edit invoice" };

export default async function EditSalePage({ params }: PageProps<"/admin/sales/[id]/edit">) {
  const user = await requirePermission("sales.edit");
  const { id } = await params;
  const sale = await db.sale.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } }, payments: { orderBy: { createdAt: "asc" } }, branch: { select: { name: true } } } });
  if (!sale || !can(user, "sales.edit", { branchId: sale.branchId })) notFound();
  const header = <PageHeader title={`Edit invoice ${sale.receiptNo}`} description={`${sale.branch.name} · ${dateTime.format(sale.createdAt)}${sale.editCount ? ` · edited ${sale.editCount} time(s)` : ""}`} back={{ href: `/sales/${sale.id}`, label: "Invoice" }} />;
  if (sale.status !== "COMPLETED") {
    return (
      <div className="max-w-3xl">
        {header}
        <Notice tone="error">{sale.status === "VOIDED" ? "This invoice is cancelled and cannot be edited." : "This invoice has returns. Use returns on the invoice page instead of editing it."}</Notice>
      </div>
    );
  }
  const [settings, data] = await Promise.all([getSettings(), editorData(sale.branchId, sale.items)]);
  return (
    <div className="max-w-3xl">
      {header}
      <InvoiceEditor
        kind="sale"
        id={sale.id}
        docNo={sale.receiptNo}
        version={sale.editCount}
        backHref={`/sales/${sale.id}`}
        lines={data.lines}
        catalog={data.catalog}
        discount={sale.discountTotal.isZero() ? "0" : sale.discountTotal.toFixed(2)}
        tax={{ taxPercent: settings.taxPercent, rounding: settings.rounding }}
        payments={sale.payments.map((p) => ({ method: p.method as PaymentMethodKey, amount: p.amount.toFixed(2), reference: p.reference ?? "" }))}
      />
    </div>
  );
}
