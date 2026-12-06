import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { LinkButton, PageHeader, td } from "@/components/ui";
import { formatRs } from "@/lib/calculations/money";
import { pageParam } from "@/lib/search-params";
import { listPurchases } from "@/features/purchases/queries";
import { purchaseParams } from "@/features/purchases/params";
import { PurchaseFilters } from "@/features/purchases/components/purchase-filters";
import { Pager, PurchaseTable, Stat } from "@/features/purchases/components/views";

export const metadata: Metadata = { title: "Purchase history" };

export default async function PurchaseHistoryPage({ searchParams }: PageProps<"/admin/purchases/history">) {
  const user = await requirePermission("purchase.view");
  const sp = await searchParams;
  const { values, range, status } = purchaseParams(sp);
  const page = pageParam(sp);
  const [items, list] = await Promise.all([
    db.rawItem.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    listPurchases({ q: values.q || undefined, itemId: values.item || undefined, supplier: values.supplier || undefined, from: range?.from, to: range?.to, status, page }),
  ]);
  const t = list.totals;
  return (
    <div>
      <PageHeader
        title="Purchase history"
        back={{ href: "/admin/purchases", label: "Bulk purchase" }}
        description={range ? `${range.title}: ${range.label}` : "All purchases, newest first. Search by purchase number, item or supplier."}
        actions={
          <div className="flex flex-wrap gap-2">
            {can(user, "purchase.manage") && <LinkButton href="/admin/purchases/new">+ Record purchase</LinkButton>}
            <LinkButton href={`/admin/purchases/report?${new URLSearchParams({ ...values, period: values.period === "all" ? "monthly" : values.period }).toString()}`} variant="outline">
              Print / PDF
            </LinkButton>
          </div>
        }
      />
      <PurchaseFilters action="/admin/purchases/history" values={values} items={items} showStatus />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Purchases" value={list.total} />
        <Stat label="Goods (qty × rate)" value={formatRs(t.subtotal)} />
        <Stat label="Expenses" value={formatRs(t.expenses)} />
        <Stat label="Net spent" value={formatRs(t.net)} hint={t.returned !== "0.00" ? `after ${formatRs(t.returned)} returned` : undefined} testId="history-net" />
      </div>
      <PurchaseTable
        rows={list.rows}
        foot={
          list.rows.length > 0 ? (
            <tr className="bg-offwhite font-bold">
              <td className={td} colSpan={4}>
                Total (all {list.total} matching, cancelled excluded)
              </td>
              <td className={`${td} text-end tabular-nums`}>{formatRs(t.expenses)}</td>
              <td className={`${td} text-end tabular-nums`}>{formatRs(t.grandTotal)}</td>
              <td className={td} />
            </tr>
          ) : undefined
        }
      />
      <Pager path="/admin/purchases/history" params={values} page={page} total={list.total} pageSize={list.pageSize} />
    </div>
  );
}
