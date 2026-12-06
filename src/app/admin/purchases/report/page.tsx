import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { PageHeader, td } from "@/components/ui";
import { d, formatRs } from "@/lib/calculations/money";
import { getSettings } from "@/features/settings/queries";
import { qs } from "@/lib/search-params";
import { issuesForReport, purchasesForReport, rawItemSummaries } from "@/features/purchases/queries";
import { purchaseParams } from "@/features/purchases/params";
import { BULK_UNIT_SHORT, bulkQty, fromBase, rawStockText, toBase } from "@/features/purchases/units";
import { PurchaseFilters } from "@/features/purchases/components/purchase-filters";
import { PurchaseTable, Stat } from "@/features/purchases/components/views";
import { IssueTable } from "@/features/purchases/components/issue-table";
import { ReportActions, type ReceiptSummary } from "@/features/reports/components/report-actions";

export const metadata: Metadata = { title: "Bulk purchase report" };

export default async function PurchaseReportPage({ searchParams }: PageProps<"/admin/purchases/report">) {
  await requirePermission("purchase.view");
  const sp = await searchParams;
  const { values, range } = purchaseParams(sp, "monthly");
  const f = { q: values.q || undefined, itemId: values.item || undefined, supplier: values.supplier || undefined, from: range?.from, to: range?.to };
  const [items, data, issues, stock, settings] = await Promise.all([
    db.rawItem.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    purchasesForReport({ ...f, status: "active" }),
    issuesForReport({ q: f.q, itemId: f.itemId, from: f.from, to: f.to }),
    rawItemSummaries({ itemId: values.item || undefined }),
    getSettings(),
  ]);
  const sum = (k: "subtotal" | "expenses" | "grandTotal" | "returnedAmount") => data.rows.reduce((s, p) => s.plus(p[k].toString()), d(0));
  const net = sum("grandTotal").minus(sum("returnedAmount"));
  // Per item: quantity bought (net of returns) and money in this period.
  const byItem = new Map<string, { name: string; unit: (typeof stock)[number]["unit"]; base: ReturnType<typeof d>; cost: ReturnType<typeof d>; count: number }>();
  for (const p of data.rows) {
    const it = byItem.get(p.item.id) ?? { name: p.item.name, unit: p.item.unit, base: d(0), cost: d(0), count: 0 };
    it.base = it.base.plus(p.baseQuantity.toString()).minus(toBase(p.returnedQty.toString(), p.unit));
    it.cost = it.cost.plus(p.grandTotal.toString()).minus(p.returnedAmount.toString());
    it.count++;
    byItem.set(p.item.id, it);
  }
  const issuedBy = new Map<string, ReturnType<typeof d>>();
  for (const r of issues) issuedBy.set(r.item.id, (issuedBy.get(r.item.id) ?? d(0)).plus(r.baseQuantity.toString()));
  const label = range ? range.label : "All time";
  const generated = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }).format(new Date());
  const summary: ReceiptSummary = {
    storeName: settings.storeName,
    title: "Bulk purchase report",
    period: label,
    branch: values.item ? (items.find((i) => i.id === values.item)?.name ?? "Item") : "All items",
    generated,
    rows: [
      { label: "Purchases", value: String(data.count) },
      { label: "Goods", value: formatRs(sum("subtotal").toFixed(2)) },
      { label: "Expenses", value: formatRs(sum("expenses").toFixed(2)) },
      { label: "Returned (money back)", value: formatRs(sum("returnedAmount").toFixed(2)) },
      { label: "Net spent", value: formatRs(net.toFixed(2)), bold: true },
      { heading: "Raw stock remaining" },
      ...stock.map((s) => ({ label: s.name, value: rawStockText(s.available, s.unit) })),
    ],
  };
  return (
    <div>
      <PageHeader
        title="Bulk purchase report"
        back={{ href: "/admin/purchases", label: "Bulk purchase" }}
        description={`${range?.title ?? "All time"}: ${label}`}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <ReportActions summary={summary} />
            <a href={`/admin/purchases/export${qs(values)}`} className="inline-flex h-10 items-center rounded-full border border-line bg-white px-4 text-sm font-semibold text-navy-900 hover:border-navy-700">
              Export CSV (Excel)
            </a>
          </div>
        }
      />
      <div className="hidden print:block">
        <p className="text-lg font-bold">{settings.storeName} — Bulk purchase report</p>
        <p className="text-sm">
          {label} · {summary.branch} · printed {generated}
        </p>
      </div>
      <PurchaseFilters action="/admin/purchases/report" values={values} items={items} allowAll />
      {data.capped && <p className="mb-3 text-sm text-amber-800">Showing the first {data.rows.length} of {data.count} purchases. Choose a shorter period to see all of them.</p>}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Purchases" value={data.count} />
        <Stat label="Goods" value={formatRs(sum("subtotal").toFixed(2))} />
        <Stat label="Expenses" value={formatRs(sum("expenses").toFixed(2))} testId="report-expenses" />
        <Stat label="Returned" value={formatRs(sum("returnedAmount").toFixed(2))} />
        <Stat label="Net spent" value={formatRs(net.toFixed(2))} testId="report-net" />
      </div>

      <section className="mb-6 break-inside-avoid">
        <h2 className="mb-2 text-lg font-bold text-navy-900">By item</h2>
        <div className="rtable-wrap overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="rtable w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line bg-offwhite text-xs font-semibold text-muted uppercase">
              <tr>
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3 text-end">Bought in period</th>
                <th className="px-4 py-3 text-end">Cost in period</th>
                <th className="px-4 py-3 text-end">Avg rate</th>
                <th className="px-4 py-3 text-end">Issued in period</th>
                <th className="px-4 py-3 text-end">Remaining now</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {stock.map((s) => {
                const p = byItem.get(s.id);
                const shown = p ? fromBase(p.base, s.unit) : d(0);
                return (
                  <tr key={s.id} data-testid="report-item">
                    <td className={td} data-label="Item">{s.name}</td>
                    <td className={`${td} text-end tabular-nums`} data-label="Bought">{p ? `${bulkQty(shown, s.unit)} (${p.count})` : "—"}</td>
                    <td className={`${td} text-end tabular-nums`} data-label="Cost">{p ? formatRs(p.cost.toFixed(2)) : "—"}</td>
                    <td className={`${td} text-end tabular-nums`} data-label="Avg rate">{p && shown.greaterThan(0) ? `${formatRs(p.cost.dividedBy(shown).toFixed(2))} / ${BULK_UNIT_SHORT[s.unit]}` : "—"}</td>
                    <td className={`${td} text-end tabular-nums`} data-label="Issued">{issuedBy.get(s.id) ? rawStockText(issuedBy.get(s.id)!, s.unit) : "—"}</td>
                    <td className={`${td} text-end font-bold tabular-nums`} data-label="Remaining">{rawStockText(s.available, s.unit)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 text-lg font-bold text-navy-900">Purchases</h2>
        <PurchaseTable rows={data.rows} link />
      </section>
      <section>
        <h2 className="mb-2 text-lg font-bold text-navy-900">Stock issued</h2>
        <IssueTable rows={issues} />
      </section>
    </div>
  );
}
