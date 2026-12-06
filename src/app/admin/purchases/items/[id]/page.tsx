import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { Badge, LinkButton, PageHeader } from "@/components/ui";
import { d, formatRs } from "@/lib/calculations/money";
import { pageParam } from "@/lib/search-params";
import { itemMovements, rawItemSummaries } from "@/features/purchases/queries";
import { BULK_UNIT_SHORT, rawStockText } from "@/features/purchases/units";
import { Pager, PurchaseTable, Stat } from "@/features/purchases/components/views";
import { MovementTable } from "@/features/purchases/components/movement-table";
import { AdjustForm, ItemEditForm } from "@/features/purchases/components/small-forms";

export const metadata: Metadata = { title: "Raw item" };

export default async function RawItemPage({ params, searchParams }: PageProps<"/admin/purchases/items/[id]">) {
  const user = await requirePermission("purchase.view");
  const { id } = await params;
  const page = pageParam(await searchParams);
  const [[s], moves, purchases] = await Promise.all([
    rawItemSummaries({ itemId: id }),
    itemMovements(id, page),
    db.bulkPurchase.findMany({ where: { itemId: id }, orderBy: [{ purchasedAt: "desc" }, { number: "desc" }], take: 20, include: { item: { select: { id: true, name: true, unit: true } }, createdBy: { select: { name: true } } } }),
  ]);
  if (!s) notFound();
  const manage = can(user, "purchase.manage");
  return (
    <div>
      <PageHeader
        title={s.name}
        back={{ href: "/admin/purchases", label: "Bulk purchase" }}
        description={<>Raw stock item {!s.isActive && <Badge>Inactive</Badge>}</>}
        actions={
          manage ? (
            <div className="flex flex-wrap gap-2">
              {d(s.available).greaterThan(0) && <LinkButton href={`/admin/purchases/issue?item=${s.id}`}>Issue stock</LinkButton>}
              <AdjustForm itemId={s.id} unit={s.unit} />
              <ItemEditForm id={s.id} name={s.name} unit={s.unit} isActive={s.isActive} />
            </div>
          ) : undefined
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Total purchased" value={rawStockText(d(s.purchased).minus(s.returned), s.unit)} hint={d(s.returned).greaterThan(0) ? `after ${rawStockText(s.returned, s.unit)} returned` : `${s.purchases} purchase(s)`} />
        <Stat label="Issued / used" value={rawStockText(s.issued, s.unit)} />
        <Stat label="Remaining" value={rawStockText(s.available, s.unit)} hint={!d(s.adjusted).isZero() ? `incl. corrections ${rawStockText(s.adjusted, s.unit)}` : undefined} testId="item-remaining" />
        <Stat label="Total cost" value={formatRs(s.totalCost)} />
        <Stat label="Average rate" value={s.averageRate ? `${formatRs(s.averageRate)} / ${BULK_UNIT_SHORT[s.unit]}` : "—"} />
      </div>
      <section className="mb-6">
        <h2 className="mb-2 text-lg font-bold text-navy-900">Movement history</h2>
        <MovementTable rows={moves.rows} unit={s.unit} />
        <Pager path={`/admin/purchases/items/${id}`} params={{}} page={page} total={moves.total} pageSize={moves.pageSize} />
      </section>
      <section>
        <h2 className="mb-2 text-lg font-bold text-navy-900">Purchases of {s.name}</h2>
        <PurchaseTable rows={purchases} />
      </section>
    </div>
  );
}
