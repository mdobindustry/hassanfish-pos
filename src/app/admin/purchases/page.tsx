import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { Badge, LinkButton, PageHeader, Table, td, th } from "@/components/ui";
import { d, formatRs } from "@/lib/calculations/money";
import { dateOnly } from "@/lib/dates";
import { reportRange } from "@/features/reports/period";
import { rawItemSummaries } from "@/features/purchases/queries";
import { BULK_UNIT_SHORT, baseUnitOf, bulkQty, rawStockText } from "@/features/purchases/units";
import { PurchaseTable, Stat } from "@/features/purchases/components/views";

export const metadata: Metadata = { title: "Bulk purchase & raw stock" };

export default async function PurchasesPage({ searchParams }: PageProps<"/admin/purchases">) {
  const user = await requirePermission("purchase.view");
  const sp = await searchParams;
  const showAll = sp.items === "all";
  const manage = can(user, "purchase.manage");
  const month = reportRange({ period: "monthly" });
  const [items, recent, monthSums, monthIssues] = await Promise.all([
    rawItemSummaries({ includeInactive: showAll }),
    db.bulkPurchase.findMany({ orderBy: [{ purchasedAt: "desc" }, { number: "desc" }], take: 8, include: { item: { select: { id: true, name: true, unit: true } }, createdBy: { select: { name: true } } } }),
    db.bulkPurchase.aggregate({ where: { voidedAt: null, purchasedAt: { gte: month.from, lt: month.to } }, _sum: { grandTotal: true, expenses: true, returnedAmount: true }, _count: true }),
    db.rawIssue.count({ where: { cancelledAt: null, issuedAt: { gte: month.from, lt: month.to } } }),
  ]);
  return (
    <div>
      <PageHeader
        title="Bulk purchase & raw stock"
        description="Record what you buy from the mandi / supplier, see how much raw stock is left, and issue it for cleaning or to a branch as ready stock."
        actions={
          manage ? (
            <div className="flex flex-wrap gap-2">
              <LinkButton href="/admin/purchases/new">+ Record purchase</LinkButton>
              <LinkButton href="/admin/purchases/issue" variant="secondary">
                Issue / convert stock
              </LinkButton>
            </div>
          ) : undefined
        }
      />
      <nav aria-label="Bulk purchase pages" className="mb-4 flex flex-wrap gap-2 text-sm print:hidden">
        <LinkButton href="/admin/purchases/history" variant="outline">Purchase history</LinkButton>
        <LinkButton href="/admin/purchases/issues" variant="outline">Issue history</LinkButton>
        <LinkButton href="/admin/purchases/report" variant="outline">Reports & print</LinkButton>
      </nav>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Raw items" value={items.filter((i) => i.isActive).length} hint={`${items.filter((i) => d(i.available).greaterThan(0)).length} with stock left`} />
        <Stat label={`Purchases — ${month.label}`} value={monthSums._count} hint={`${monthIssues} issue(s) this month`} />
        <Stat label="Spent this month" value={formatRs(d(monthSums._sum.grandTotal?.toString()).minus(d(monthSums._sum.returnedAmount?.toString())).toFixed(2))} hint="after supplier returns" testId="month-spent" />
        <Stat label="Expenses this month" value={formatRs(d(monthSums._sum.expenses?.toString()).toFixed(2))} hint="transport, labour, ice…" />
      </div>

      <section aria-labelledby="raw-stock" className="mb-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 id="raw-stock" className="text-lg font-bold text-navy-900">
            Raw stock
          </h2>
          <Link href={showAll ? "/admin/purchases" : "/admin/purchases?items=all"} className="text-sm font-semibold text-navy-900 hover:underline">
            {showAll ? "Hide inactive items" : "Show inactive items"}
          </Link>
        </div>
        <Table
          head={
            <tr>
              <th className={th}>Item</th>
              <th className={`${th} text-end`}>Purchased</th>
              <th className={`${th} text-end`}>Issued / used</th>
              <th className={`${th} text-end`}>Remaining</th>
              <th className={`${th} text-end`}>Total cost</th>
              <th className={`${th} text-end`}>Average rate</th>
            </tr>
          }
          empty={items.length === 0 ? <p className="p-6 text-center text-sm text-muted">No raw stock yet. Record your first bulk purchase.</p> : undefined}
        >
          {items.map((i) => {
            const b = baseUnitOf(i.unit);
            return (
              <tr key={i.id} data-testid="raw-item-row">
                <td className={td} data-label="Item">
                  <Link href={`/admin/purchases/items/${i.id}`} className="font-bold text-navy-900 hover:underline">
                    {i.name}
                  </Link>
                  {!i.isActive && <> <Badge>Inactive</Badge></>}
                  <span className="block text-xs text-muted">{i.purchases} purchase(s){i.lastPurchase ? ` · last ${dateOnly.format(i.lastPurchase)}` : ""}</span>
                </td>
                <td className={`${td} text-end tabular-nums`} data-label="Purchased">
                  {rawStockText(d(i.purchased).minus(i.returned), i.unit)}
                  {d(i.returned).greaterThan(0) && <span className="block text-xs text-amber-800">returned {bulkQty(i.returned, b)}</span>}
                </td>
                <td className={`${td} text-end tabular-nums`} data-label="Issued / used">{rawStockText(i.issued, i.unit)}</td>
                <td className={`${td} text-end font-extrabold tabular-nums ${d(i.available).isZero() ? "text-muted" : "text-navy-900"}`} data-label="Remaining" data-testid="raw-remaining">
                  {rawStockText(i.available, i.unit)}
                  {!d(i.adjusted).isZero() && <span className="block text-xs font-normal text-muted">corrections {bulkQty(i.adjusted, b)}</span>}
                </td>
                <td className={`${td} text-end tabular-nums`} data-label="Total cost">{formatRs(i.totalCost)}</td>
                <td className={`${td} text-end tabular-nums`} data-label="Average rate">{i.averageRate ? `${formatRs(i.averageRate)} / ${BULK_UNIT_SHORT[i.unit]}` : "—"}</td>
              </tr>
            );
          })}
        </Table>
      </section>

      <section aria-labelledby="recent">
        <div className="mb-2 flex items-center justify-between">
          <h2 id="recent" className="text-lg font-bold text-navy-900">
            Latest purchases
          </h2>
          <Link href="/admin/purchases/history" className="text-sm font-semibold text-navy-900 hover:underline">
            All purchases →
          </Link>
        </div>
        <PurchaseTable rows={recent} />
      </section>
    </div>
  );
}
