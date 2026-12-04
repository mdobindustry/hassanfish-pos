import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { getSaleForUser } from "@/features/sales/queries";
import { getSettings } from "@/features/settings/queries";
import { ReceiptView } from "@/features/receipts/receipt-view";
import { toReceiptData } from "@/features/receipts/receipt-data";
import { PrintActions } from "@/features/printing/print-actions";
import { can } from "@/lib/permissions";
import { returnable } from "@/features/inventory/service";
import { SaleStockActions } from "@/features/inventory/components/sale-stock-actions";
import { formatQty } from "@/lib/calculations/money";
import { unitText } from "@/features/inventory/units";

export const metadata: Metadata = { title: "Receipt" };

export default async function SalePage({ params }: PageProps<"/sales/[id]">) {
  const user = await requirePermission("sales.view");
  const { id } = await params;
  const [sale, settings] = await Promise.all([getSaleForUser(user, id), getSettings()]);
  if (!sale) notFound();
  return (
    <main className="min-h-dvh bg-[#eef2f5] px-4 py-6 print:bg-white print:p-0">
      {/* Thermal paper: no page margins, width from settings. */}
      <style>{`@media print { @page { size: ${settings.defaultPaper === "MM58" ? "58mm" : "80mm"} auto; margin: 0; } body { background: #fff; } }`}</style>
      <div className="mx-auto mb-4 flex max-w-md items-center justify-between text-sm print:hidden">
        <Link href="/sales" className="font-semibold text-navy-900 hover:underline">← Bills</Link>
        <Link href="/pos" className="rounded-lg bg-navy-900 px-4 py-2 font-semibold text-white">Back to till</Link>
      </div>
      <ReceiptView sale={sale} settings={settings} width={settings.defaultPaper} />
      <PrintActions receipt={toReceiptData(sale, settings)} />
      <StockActions saleId={sale.id} receiptNo={sale.receiptNo} branchId={sale.branchId} status={sale.status} user={user} />
    </main>
  );
}

async function StockActions({ saleId, receiptNo, branchId, status, user }: { saleId: string; receiptNo: string; branchId: string; status: string; user: Parameters<typeof can>[0] }) {
  const canVoid = status === "COMPLETED" && can(user, "sales.void", { branchId });
  const canReturn = (status === "COMPLETED" || status === "PARTIALLY_REFUNDED") && can(user, "sales.refund", { branchId });
  if (status === "VOIDED") {
    return (
      <p role="status" className="mx-auto mt-4 print:hidden max-w-md rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        Invoice {receiptNo} cancelled. The items are back in stock.
      </p>
    );
  }
  if (!canVoid && !canReturn) return null;
  const info = await returnable(saleId);
  if (!info) return null;
  const allowDecimal = new Set(info.items.filter((x) => x.item.unit === "KG" || x.item.unit === "GRAM").map((x) => x.item.id));
  const items = info.items
    .filter((x) => x.item.productId)
    .map((x) => ({ id: x.item.id, name: x.item.name, unit: unitText(x.item.unit, x.item.unitLabel), sold: formatQty(x.item.quantity.toString()), remaining: formatQty(x.remaining.toString()), allowDecimal: allowDecimal.has(x.item.id) || !x.item.quantity.isInteger() }));
  return <SaleStockActions saleId={saleId} receiptNo={receiptNo} canVoid={canVoid} canReturn={canReturn} items={items} />;
}
