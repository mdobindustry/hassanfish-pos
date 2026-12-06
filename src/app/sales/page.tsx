import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { saleScope } from "@/features/sales/queries";
import { SalesTable } from "@/features/sales/components/sales-table";
import { startOfPktDay } from "@/lib/dates";
import { param } from "@/lib/search-params";
import { can } from "@/lib/permissions";
import { TillHeader } from "@/components/layout/till-header";

export const metadata: Metadata = { title: "Bills" };

/** Till-side list: today's bills (cashiers see only their own). */
export default async function TillSalesPage({ searchParams }: PageProps<"/sales">) {
  const user = await requirePermission("sales.view");
  const q = param(await searchParams, "q", 30)?.toUpperCase();
  const rows = await db.sale.findMany({
    where: { ...saleScope(user), ...(q ? { receiptNo: { contains: q } } : { createdAt: { gte: startOfPktDay() } }) },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { branch: { select: { code: true } }, cashier: { select: { name: true } }, _count: { select: { items: true } } },
  });
  const till = user.branch && can(user, "pos.sell", { branchId: user.branch.id }) ? { ...user, branch: user.branch } : null;
  return (
    <div className={till ? "tabbar-pad min-h-dvh lg:pb-0" : "min-h-dvh"}>
    {till && <TillHeader user={till} current="sales" />}
    <main className="mx-auto max-w-5xl px-4 py-5 sm:py-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-navy-900 sm:text-2xl">{q ? `Bills matching ${q}` : "Today's bills"}</h1>
          <p className="text-sm text-muted">{user.role === "CASHIER" || user.role === "ORDER_TAKER" ? "Your bills only." : "Bills of your branches."}</p>
        </div>
        <Link href="/pos" className={`rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white ${till ? "hidden lg:inline-block" : ""}`}>Back to till</Link>
      </div>
      <form className="mb-4 flex gap-2" role="search">
        <input name="q" defaultValue={q} placeholder="Receipt number, e.g. LHR-000123" aria-label="Receipt number" className="h-11 flex-1 rounded-lg border border-line bg-white px-3 font-mono" />
        <button className="h-11 rounded-lg bg-navy-900 px-4 font-semibold text-white">Find</button>
      </form>
      <SalesTable rows={rows} showBranch={user.branchIds.length > 1} />
    </main>
    </div>
  );
}
