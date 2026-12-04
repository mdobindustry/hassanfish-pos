import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { PageHeader } from "@/components/ui";
import { stockByBranch, stockItems } from "@/features/inventory/queries";
import { AssignForm } from "@/features/inventory/components/assign-form";
import { param } from "@/lib/search-params";

export const metadata: Metadata = { title: "Assign stock" };

export default async function AssignStockPage({ searchParams }: PageProps<"/admin/stock/assign">) {
  await requirePermission("stock.transfer");
  const sp = await searchParams;
  const [branches, items, stock] = await Promise.all([
    db.branch.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    stockItems(),
    stockByBranch(null),
  ]);
  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Assign stock to a branch"
        back={{ href: "/admin/stock", label: "Branch stock" }}
        description="Type how much of each item goes to the branch. Weighed items can be entered in kg or g. Everything is saved as one numbered transfer and added to the branch's stock."
      />
      <AssignForm branches={branches} items={items} stock={stock} initialBranch={param(sp, "branch", 40)} />
    </div>
  );
}
