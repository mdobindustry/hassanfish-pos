import type { Metadata } from "next";
import Link from "next/link";
import { requireTill, denyUnless } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { HistoryView } from "@/features/inventory/components/history-view";

export const metadata: Metadata = { title: "Stock history" };

export default async function BranchStockHistoryPage({ searchParams }: PageProps<"/stock/history">) {
  const user = await requireTill();
  denyUnless(can(user, "stock.view", { branchId: user.branch.id }));
  return (
    <>
      <Link href="/stock" className="text-sm font-semibold text-navy-900 hover:underline print:hidden">← My branch stock</Link>
      <h1 className="mt-1 mb-4 text-2xl font-bold text-navy-900">Stock history · {user.branch.name}</h1>
      <HistoryView sp={await searchParams} basePath="/stock/history" branchIds={[user.branch.id]} />
    </>
  );
}
