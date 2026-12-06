import { getCurrentUser } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { toCsv } from "@/lib/csv";
import { purchasesForReport } from "@/features/purchases/queries";
import { purchaseParams } from "@/features/purchases/params";
import { purchaseNo } from "@/features/purchases/units";

export const dynamic = "force-dynamic";

/** Purchases matching the report filters, as CSV (opens in Excel). */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "purchase.view")) return new Response("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const { values, range, status } = purchaseParams(sp, "monthly");
  const { rows } = await purchasesForReport({ q: values.q || undefined, itemId: values.item || undefined, supplier: values.supplier || undefined, from: range?.from, to: range?.to, status }, 20000);
  const pkt = (t: Date) => new Date(t.getTime() + 5 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
  const csv = toCsv([
    ["Purchase no", "Date (PKT)", "Item", "Supplier", "Quantity", "Unit", "Base qty (kg/pcs)", "Rate", "Subtotal", "Expenses", "Grand total", "Returned qty", "Returned amount", "Status", "Recorded by", "Notes"],
    ...rows.map((p) => [
      purchaseNo(p.number),
      pkt(p.purchasedAt),
      p.item.name,
      p.supplier ?? "",
      p.quantity.toString(),
      p.unit,
      p.baseQuantity.toString(),
      p.rate.toString(),
      p.subtotal.toString(),
      p.expenses.toString(),
      p.grandTotal.toString(),
      p.returnedQty.toString(),
      p.returnedAmount.toString(),
      p.voidedAt ? "Cancelled" : "Valid",
      p.createdBy.name,
      p.notes ?? "",
    ]),
  ]);
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="bulk-purchases-${stamp}.csv"`, "Cache-Control": "no-store" } });
}
