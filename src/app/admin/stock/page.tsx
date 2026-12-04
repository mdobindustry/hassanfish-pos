import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { PageHeader, LinkButton, Table, td, th, Badge } from "@/components/ui";
import { stockReport, type StockRow } from "@/features/inventory/report";
import { reportParams } from "@/features/inventory/params";
import { StockReportView, STATUS_TONE } from "@/features/inventory/components/stock-report-view";
import { StockFilters } from "@/features/inventory/components/stock-filters";
import { stockQty } from "@/features/inventory/units";
import { qs } from "@/lib/search-params";
import { PrintPageButton } from "@/features/inventory/components/print-page-button";

export const metadata: Metadata = { title: "Branch stock" };

export default async function AdminStockPage({ searchParams }: PageProps<"/admin/stock">) {
  const user = await requirePermission("stock.view");
  const { v, range, hasPeriod } = reportParams(await searchParams);
  const [branches, categories] = await Promise.all([
    db.branch.findMany({ where: user.role === "SUPER_ADMIN" ? {} : { id: { in: user.branchIds } }, orderBy: [{ isActive: "desc" }, { name: "asc" }], select: { id: true, name: true, code: true, isActive: true } }),
    db.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const showAll = branches.length > 1 && (!v.branch || v.branch === "all");
  const selected = showAll ? null : (branches.find((b) => b.id === v.branch) ?? branches[0]);
  const rows = await stockReport({ branchIds: selected ? [selected.id] : branches.map((b) => b.id), from: range.from, to: range.to, categoryId: v.category, q: v.q });
  const canAssign = can(user, "stock.transfer");
  const canAdjust = can(user, "stock.adjust");
  const branchOptions = [...(branches.length > 1 ? [{ id: "all", name: "All branches (compare)" }] : []), ...branches.map((b) => ({ id: b.id, name: b.name }))];
  const keep = { period: v.period, from: v.from, to: v.to, category: v.category, q: v.q };

  return (
    <div className="max-w-7xl">
      <PageHeader
        title="Branch stock management"
        description="Stock given to each branch, what was sold and what is left. Sales, deliveries, cancelled invoices and returns update it automatically."
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            {canAssign && <LinkButton href={`/admin/stock/assign${selected ? qs({ branch: selected.id }) : ""}`}>Assign stock</LinkButton>}
            {canAdjust && <LinkButton href={`/admin/stock/adjust${selected ? qs({ branch: selected.id }) : ""}`} variant="outline">Correct stock</LinkButton>}
            <LinkButton href={`/admin/stock/history${selected ? qs({ branch: selected.id }) : ""}`} variant="outline">History</LinkButton>
            <PrintPageButton />
          </div>
        }
      />
      <nav aria-label="Branches" className="mb-3 flex flex-wrap gap-2 print:hidden">
        {branchOptions.map((b) => {
          const active = showAll ? b.id === "all" : b.id === selected?.id;
          return (
            <Link key={b.id} href={`/admin/stock${qs({ ...keep, branch: b.id })}`} aria-current={active ? "page" : undefined} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 ring-line ${active ? "bg-navy-900 text-white ring-navy-900" : "bg-white text-navy-900 hover:bg-navy-100"}`}>
              {b.name}
            </Link>
          );
        })}
      </nav>
      <StockFilters values={{ ...v, branch: showAll ? "all" : selected?.id }} categories={categories} branches={branchOptions} />
      <h2 className="mb-3 text-xl font-bold text-navy-900">{showAll ? "All branches" : selected?.name} <span className="text-sm font-normal text-muted">· {range.label}</span></h2>
      {showAll ? <Compare rows={rows} branches={branches} hasPeriod={hasPeriod} keep={keep} /> : <StockReportView rows={rows} period={range.label} hasPeriod={hasPeriod} />}
    </div>
  );
}

/** Branches side by side: per branch totals, then each item's remaining stock in every branch. */
function Compare({ rows, branches, hasPeriod, keep }: { rows: StockRow[]; branches: { id: string; name: string; code: string }[]; hasPeriod: boolean; keep: Record<string, string | undefined> }) {
  const items = new Map<string, StockRow>();
  const cell = new Map<string, StockRow>();
  for (const r of rows) {
    if (!items.has(r.key)) items.set(r.key, r);
    cell.set(`${r.branchId}|${r.key}`, r);
  }
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {branches.map((b) => {
          const br = rows.filter((r) => r.branchId === b.id);
          const low = br.filter((r) => r.status === "LOW").length;
          const out = br.filter((r) => r.status === "OUT" || r.status === "SHORT").length;
          return (
            <Link key={b.id} href={`/admin/stock${qs({ ...keep, branch: b.id })}`} className="rounded-2xl border border-line bg-white p-4 transition hover:border-navy-700/40">
              <p className="font-bold text-navy-900">{b.name} <span className="font-mono text-xs text-muted">{b.code}</span></p>
              <p className="mt-2 text-sm text-muted">{br.length} item(s) stocked</p>
              <p className="mt-1 flex flex-wrap gap-2 text-xs">
                <Badge tone="green">{br.length - low - out} in stock</Badge>
                <Badge tone={low ? "amber" : "gray"}>{low} low</Badge>
                <Badge tone={out ? "red" : "gray"}>{out} out / short</Badge>
              </p>
            </Link>
          );
        })}
      </div>
      <section aria-labelledby="cmp-h">
        <h3 id="cmp-h" className="mb-2 text-lg font-bold text-navy-900">Compare branches</h3>
        <Table
          head={
            <tr>
              <th className={th}>Item</th>
              {branches.map((b) => (
                <th key={b.id} className={`${th} text-end`}>{b.code}</th>
              ))}
            </tr>
          }
          empty={items.size === 0 ? <p className="p-8 text-center text-sm text-muted">No stock assigned yet. Use “Assign stock”.</p> : undefined}
        >
          {[...items.values()].map((it) => (
            <tr key={it.key}>
              <td className={td}>
                <span className="font-semibold">{it.name}</span>
                <span className="block text-xs text-muted">{it.category}</span>
              </td>
              {branches.map((b) => {
                const c = cell.get(`${b.id}|${it.key}`);
                return (
                  <td key={b.id} className={`${td} text-end tabular-nums`}>
                    {c ? (
                      <>
                        <span className={`font-bold ${STATUS_TONE[c.status] === "red" ? "text-brand-red" : STATUS_TONE[c.status] === "amber" ? "text-amber-700" : "text-navy-900"}`}>{stockQty(c.closing.toString(), c.unit, c.unitLabel)}</span>
                        <span className="block text-xs text-muted">
                          rcvd {stockQty(c.received.toString(), c.unit, c.unitLabel)} · sold {stockQty(c.sold.toString(), c.unit, c.unitLabel)}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </Table>
        <p className="mt-1 text-xs text-muted">Big number: {hasPeriod ? "stock at the end of the period" : "remaining now"}. Red = out or sold more than received; amber = running low.</p>
      </section>
    </div>
  );
}
