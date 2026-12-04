import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { param, qs } from "@/lib/search-params";
import { getSettings } from "@/features/settings/queries";
import { formatRs } from "@/lib/calculations/money";
import { methodLabel } from "@/lib/payment-methods";
import { analytics, deliveryHistory, derived } from "@/features/reports/analytics";
import { reportRange, trendUnit } from "@/features/reports/period";
import { ReportFilters } from "@/features/reports/components/report-filters";
import { ReportActions, type ReceiptSummary } from "@/features/reports/components/report-actions";
import { BranchAnalytics, DeliveryReport, ProductSales, qtyByUnit, SalesAndFinance } from "@/features/reports/components/report-view";

export const metadata: Metadata = { title: "Reports & analytics" };

export default async function ReportsPage({ searchParams }: PageProps<"/admin/reports">) {
  const user = await requirePermission("reports.view");
  const sp = await searchParams;
  const v = {
    period: param(sp, "period", 10),
    date: param(sp, "date", 10),
    month: param(sp, "month", 7),
    from: param(sp, "from", 10),
    to: param(sp, "to", 10),
    branch: param(sp, "branch", 40),
    category: param(sp, "category", 40),
    group: param(sp, "group", 5),
  };
  const range = reportRange(v);
  const unit = trendUnit(range.days, v.group);
  // Admin: every branch. Managers / auditors: only their own branches.
  const [branches, categories, settings] = await Promise.all([
    db.branch.findMany({ where: user.role === "SUPER_ADMIN" ? {} : { id: { in: user.branchIds } }, orderBy: [{ isActive: "desc" }, { name: "asc" }], select: { id: true, name: true, code: true } }),
    db.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    getSettings(),
  ]);
  const selected = branches.length === 1 ? branches[0] : branches.find((b) => b.id === v.branch);
  const scope = selected ? [selected] : branches;
  const branchIds = scope.map((b) => b.id);
  const category = v.category && (v.category === "none" || categories.some((c) => c.id === v.category)) ? v.category : undefined;
  const [a, history] = await Promise.all([
    analytics({ branchIds, from: range.from, to: range.to, categoryId: category, trendUnit: unit }),
    deliveryHistory({ branchIds, from: range.from, to: range.to }),
  ]);
  const f = a.total;
  const x = derived(f);
  const branchName = selected ? selected.name : branches.length ? "All branches (combined)" : "No branch";
  const categoryName = category === "none" ? "Uncategorised" : categories.find((c) => c.id === category)?.name;
  const generated = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }).format(new Date());
  const rs = (n: { toFixed(k: number): string }) => formatRs(n.toFixed(2));
  const summary: ReceiptSummary = {
    storeName: settings.storeName,
    title: `${range.title}`,
    period: range.label,
    branch: branchName,
    generated,
    rows: [
      { label: "Total orders", value: String(x.orders) },
      { label: "In-store bills", value: `${f.bills} / ${rs(f.billsAmount)}` },
      { label: "Delivery orders", value: `${f.deliveries.orders} / ${rs(f.deliveries.amount)}` },
      { label: "Products sold", value: qtyByUnit(a.products) },
      { label: "Cancelled", value: String(x.cancelled) },
      { label: "Returns (refunds)", value: `${f.returned} / ${rs(f.refundAmount)}` },
      { heading: "Financial summary" },
      { label: "Total revenue", value: rs(x.revenue), bold: true },
      { label: "Amount received", value: rs(x.received) },
      { label: "Outstanding", value: rs(x.outstanding) },
      { label: "Delivery fares", value: rs(f.deliveries.fare) },
      { label: "COD collection", value: rs(f.cod.collect) },
      { heading: "Received by method" },
      ...[...f.methods.entries()].filter(([, val]) => !val.isZero()).map(([m, val]) => ({ label: methodLabel(m), value: rs(val) })),
      ...(f.cod.amount.minus(f.codReceived.amount).isZero() ? [] : [{ label: "COD with riders", value: rs(f.cod.amount.minus(f.codReceived.amount)) }]),
    ],
  };
  const deliveriesHref = `/admin/deliveries${qs({ from: range.fromDay, to: range.toDay, branch: selected?.id })}`;

  return (
    <div className="max-w-7xl">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Reports &amp; analytics</h1>
          <p className="text-sm text-muted">Sales, payments, products, branches and deliveries for any period — from the recorded bills and orders.</p>
        </div>
        <ReportActions summary={summary} />
      </div>
      <ReportFilters
        values={{ period: range.period, date: range.date, month: range.month, from: range.fromDay, to: range.toDay, branch: selected && branches.length > 1 ? selected.id : "all", category: category ?? "", group: v.group ?? "" }}
        branches={branches}
        categories={categories}
      />

      <header className="mb-5 rounded-2xl border border-line bg-white p-4 print:rounded-none print:border-0 print:border-b-2 print:border-black print:p-0 print:pb-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-bold tracking-wider text-muted uppercase">{settings.storeName}</p>
            <h2 className="text-xl font-extrabold text-navy-900" data-testid="report-title">
              {range.title} · {range.label}
            </h2>
            <p className="text-sm text-ink">
              Branch: <strong>{branchName}</strong>
              {categoryName && (
                <>
                  {" "}· Products: <strong>{categoryName}</strong>
                </>
              )}
            </p>
          </div>
          <p className="text-xs text-muted">Generated {generated}</p>
        </div>
      </header>

      <SalesAndFinance f={f} products={a.products} />
      <ProductSales rows={a.products} title={`Product-wise sales${categoryName ? ` · ${categoryName}` : ""}`} />
      {scope.length > 1 && <BranchAnalytics a={a} branches={scope} unit={unit} />}
      {scope.length > 1 &&
        scope.map((b) => (a.productsByBranch.get(b.id)?.length ? <ProductSales key={b.id} id={`prod-${b.code}`} rows={a.productsByBranch.get(b.id)!} title={`${b.name}: product sales`} limit={10} /> : null))}
      {scope.length === 1 && <BranchAnalytics a={a} branches={scope} unit={unit} />}
      <DeliveryReport f={f} history={history} showBranch={scope.length > 1} historyHref={deliveriesHref} />

      <footer className="mt-6 border-t border-line pt-3 text-xs leading-relaxed text-muted">
        <p>
          <strong>How the figures are worked out:</strong> cancelled bills and cancelled delivery orders are not counted. Refunds are deducted on the day they were given. In-store bills are paid at the counter;
          delivery orders count as paid when paid in advance or when the cash on delivery is handed in. Delivery fares belong to the rider and are not part of sales. Product amounts include each bill&apos;s
          discount in proportion. {categoryName ? "The category filter applies to the product tables only." : ""}
        </p>
        <p className="mt-1">
          {settings.storeName} · {range.title} · {range.label} · {branchName} · Generated {generated} · Total revenue {rs(x.revenue)}
        </p>
      </footer>
    </div>
  );
}
