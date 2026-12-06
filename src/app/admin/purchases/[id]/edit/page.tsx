import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { PageHeader } from "@/components/ui";
import { formLists } from "@/features/purchases/form-data";
import { getPurchase } from "@/features/purchases/queries";
import { PurchaseForm } from "@/features/purchases/components/purchase-form";
import { pktInput } from "@/features/purchases/time";
import { purchaseNo } from "@/features/purchases/units";

export const metadata: Metadata = { title: "Correct purchase" };
export const dynamic = "force-dynamic";

export default async function EditPurchasePage({ params }: PageProps<"/admin/purchases/[id]/edit">) {
  await requirePermission("purchase.manage");
  const { id } = await params;
  const [p, lists] = await Promise.all([getPurchase(id), formLists()]);
  if (!p) notFound();
  if (p.voidedAt) redirect(`/admin/purchases/${id}`);
  return (
    <div className="max-w-3xl">
      <PageHeader title={`Correct ${purchaseNo(p.number)}`} back={{ href: `/admin/purchases/${id}`, label: purchaseNo(p.number) }} description="Raw stock changes by the difference. The old and new values and your reason are kept in the history." />
      <PurchaseForm
        items={lists.items}
        suppliers={lists.suppliers}
        now={pktInput()}
        edit={{ id, editCount: p.editCount, number: purchaseNo(p.number), itemUnit: p.item.unit }}
        initial={{ itemName: p.item.name, purchasedAt: pktInput(p.purchasedAt), supplier: p.supplier ?? "", quantity: p.quantity.toString(), unit: p.unit, rate: p.rate.toString(), expenses: p.expenses.toString(), notes: p.notes ?? "" }}
      />
    </div>
  );
}
