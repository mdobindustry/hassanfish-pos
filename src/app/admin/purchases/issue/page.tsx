import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { PageHeader } from "@/components/ui";
import { param } from "@/lib/search-params";
import { stockItems } from "@/features/inventory/queries";
import { formLists } from "@/features/purchases/form-data";
import { IssueForm } from "@/features/purchases/components/issue-form";
import { pktInput } from "@/features/purchases/time";

export const metadata: Metadata = { title: "Issue raw stock" };
export const dynamic = "force-dynamic";

export default async function IssuePage({ searchParams }: PageProps<"/admin/purchases/issue">) {
  await requirePermission("purchase.manage");
  const sp = await searchParams;
  const [{ items }, branches, products] = await Promise.all([formLists(), db.branch.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }), stockItems()]);
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Issue / convert raw stock"
        back={{ href: "/admin/purchases", label: "Bulk purchase" }}
        description="Example: 30 Mann bought, 5 Mann issued → 25 Mann remain. If it goes to a branch as ready stock, enter what you actually got after cleaning — that amount is added to the branch's stock."
      />
      <IssueForm items={items.filter((i) => Number(i.available) > 0)} branches={branches} products={products} now={pktInput()} initialItem={param(sp, "item", 40)} />
    </div>
  );
}
