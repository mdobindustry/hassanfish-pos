import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { LinkButton, PageHeader } from "@/components/ui";
import { pageParam } from "@/lib/search-params";
import { listIssues } from "@/features/purchases/queries";
import { purchaseParams } from "@/features/purchases/params";
import { PurchaseFilters } from "@/features/purchases/components/purchase-filters";
import { IssueTable } from "@/features/purchases/components/issue-table";
import { Pager } from "@/features/purchases/components/views";

export const metadata: Metadata = { title: "Issue history" };

export default async function IssuesPage({ searchParams }: PageProps<"/admin/purchases/issues">) {
  const user = await requirePermission("purchase.view");
  const sp = await searchParams;
  const { values, range } = purchaseParams(sp);
  const page = pageParam(sp);
  const [items, list] = await Promise.all([
    db.rawItem.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    listIssues({ q: values.q || undefined, itemId: values.item || undefined, from: range?.from, to: range?.to, page }),
  ]);
  return (
    <div>
      <PageHeader
        title="Issue history"
        back={{ href: "/admin/purchases", label: "Bulk purchase" }}
        description="Raw stock taken out for processing or sent to branches as ready stock."
        actions={can(user, "purchase.manage") ? <LinkButton href="/admin/purchases/issue">Issue / convert stock</LinkButton> : undefined}
      />
      <PurchaseFilters action="/admin/purchases/issues" values={values} items={items} showSupplier={false} />
      <IssueTable rows={list.rows} />
      <Pager path="/admin/purchases/issues" params={values} page={page} total={list.total} pageSize={list.pageSize} />
    </div>
  );
}
