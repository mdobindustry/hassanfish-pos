import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { getSaleForUser } from "@/features/sales/queries";
import { getSettings } from "@/features/settings/queries";
import { ReceiptView } from "@/features/receipts/receipt-view";

export const metadata: Metadata = { title: "Receipt" };

export default async function SalePage({ params }: PageProps<"/sales/[id]">) {
  const user = await requirePermission("sales.view");
  const { id } = await params;
  const [sale, settings] = await Promise.all([getSaleForUser(user, id), getSettings()]);
  if (!sale) notFound();
  return (
    <main className="min-h-dvh bg-[#eef2f5] px-4 py-6">
      <div className="mx-auto mb-4 flex max-w-md items-center justify-between text-sm">
        <Link href="/sales" className="font-semibold text-navy-900 hover:underline">← Bills</Link>
        <Link href="/pos" className="rounded-lg bg-navy-900 px-4 py-2 font-semibold text-white">Back to till</Link>
      </div>
      <ReceiptView sale={sale} settings={settings} width={settings.defaultPaper} />
      <p className="mx-auto mt-4 max-w-md text-center text-xs text-muted">Printing on the thermal printer arrives in Phase 3.</p>
    </main>
  );
}
