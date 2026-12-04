import type { Metadata } from "next";
import Link from "next/link";
import { requireTill } from "@/lib/auth/guard";
import { denyUnless } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { stockReport } from "@/features/inventory/report";
import { reportParams } from "@/features/inventory/params";
import { listMovements } from "@/features/inventory/queries";
import { StockReportView } from "@/features/inventory/components/stock-report-view";
import { StockFilters } from "@/features/inventory/components/stock-filters";
import { MovementsTable } from "@/features/inventory/components/movements-table";
import { PrintPageButton } from "@/features/inventory/components/print-page-button";

export const metadata: Metadata = { title: "My branch stock" };

/** The branch's own stock: received from the admin, sold, remaining. Read-only for the branch. */
export default async function MyStockPage({ searchParams }: PageProps<"/stock">) {
  const user = await requireTill();
  denyUnless(can(user, "stock.view", { branchId: user.branch.id }));
  const { v, range, hasPeriod } = reportParams(await searchParams);
  const [rows, categories, received] = await Promise.all([
    stockReport({ branchIds: [user.branch.id], from: range.from, to: range.to, categoryId: v.category, q: v.q }),
    db.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    listMovements({ branchIds: [user.branch.id], type: "TRANSFER_IN", page: 1 }, 10),
  ]);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">My branch stock</h1>
          <p className="text-sm text-muted">{user.branch.name} · stock from the admin, what was sold and what is left. Updated with every bill.</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Link href="/stock/history" className="inline-flex h-10 items-center rounded-full border border-line bg-white px-4 text-sm font-semibold text-navy-900">Stock history</Link>
          <PrintPageButton />
        </div>
      </div>
      <StockFilters values={v} categories={categories} />
      <StockReportView rows={rows} period={range.label} hasPeriod={hasPeriod} />
      <section aria-labelledby="recv-h" className="mt-6">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 id="recv-h" className="text-lg font-bold text-navy-900">Stock received</h2>
          <Link href="/stock/history?type=TRANSFER_IN" className="text-sm font-semibold text-navy-900 underline print:hidden">All receipts</Link>
        </div>
        <MovementsTable rows={received.rows} showBranch={false} />
      </section>
    </>
  );
}
