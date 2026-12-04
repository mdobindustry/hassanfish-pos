import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { PageHeader } from "@/components/ui";
import { stockByBranch, stockItems } from "@/features/inventory/queries";
import { AdjustForm } from "@/features/inventory/components/adjust-form";
import { param } from "@/lib/search-params";

export const metadata: Metadata = { title: "Correct stock" };

export default async function AdjustStockPage({ searchParams }: PageProps<"/admin/stock/adjust">) {
  await requirePermission("stock.adjust");
  const sp = await searchParams;
  const [branches, items, stock] = await Promise.all([
    db.branch.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }], select: { id: true, name: true } }),
    stockItems(),
    stockByBranch(null),
  ]);
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Correct stock"
        back={{ href: "/admin/stock", label: "Branch stock" }}
        description="For damage, wastage or counting differences. Every correction is saved with the reason, the date and your name. Customer returns are taken on the invoice instead (Bills → open the bill → Return items)."
      />
      <AdjustForm branches={branches} items={items} stock={stock} initialBranch={param(sp, "branch", 40)} />
    </div>
  );
}
