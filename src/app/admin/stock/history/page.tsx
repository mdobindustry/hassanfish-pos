import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { PageHeader } from "@/components/ui";
import { HistoryView } from "@/features/inventory/components/history-view";
import { PrintPageButton } from "@/features/inventory/components/print-page-button";

export const metadata: Metadata = { title: "Stock history" };

export default async function AdminStockHistoryPage({ searchParams }: PageProps<"/admin/stock/history">) {
  const user = await requirePermission("stock.view");
  const branchIds = user.role === "SUPER_ADMIN" ? null : user.branchIds;
  const branches = await db.branch.findMany({ where: branchIds ? { id: { in: branchIds } } : {}, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <div className="max-w-7xl">
      <PageHeader title="Stock history" back={{ href: "/admin/stock", label: "Branch stock" }} description="Every transfer, sale, delivery, cancelled invoice, return and correction — with date, quantity, user and reason." actions={<PrintPageButton />} />
      <HistoryView sp={await searchParams} basePath="/admin/stock/history" branchIds={branchIds} branches={branches} />
    </div>
  );
}
