import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { dateTime } from "@/lib/dates";
import { stockQty } from "@/features/inventory/units";
import { PrintPageButton } from "@/features/inventory/components/print-page-button";

export const metadata: Metadata = { title: "Stock transfer" };

/** Transfer note: what the admin sent to the branch (printable, for checking the delivery). */
export default async function TransferPage({ params }: PageProps<"/transfers/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const t = await db.stockTransfer.findUnique({ where: { id }, include: { branch: true, createdBy: { select: { name: true } }, movements: { orderBy: { name: "asc" } } } });
  if (!t || !can(user, "stock.view", { branchId: t.branchId })) notFound();
  return (
    <main className="mx-auto min-h-dvh max-w-2xl px-4 py-6">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href={user.role === "SUPER_ADMIN" || user.role === "AUDITOR" ? "/admin/stock/history?type=TRANSFER_IN" : "/stock"} className="text-sm font-semibold text-navy-900 hover:underline">← Back</Link>
        <PrintPageButton />
      </div>
      <article className="rounded-2xl border border-line bg-white p-6 print:border-0 print:p-0">
        <p className="text-xs font-bold tracking-wider text-muted uppercase">Stock transfer note</p>
        <h1 className="font-mono text-2xl font-bold text-navy-900">{t.transferNo}</h1>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div><dt className="text-muted">To branch</dt><dd className="font-semibold">{t.branch.name}</dd></div>
          <div><dt className="text-muted">Date</dt><dd className="font-semibold">{dateTime.format(t.createdAt)}</dd></div>
          <div><dt className="text-muted">Sent by</dt><dd className="font-semibold">{t.createdBy.name}</dd></div>
          {t.note && <div><dt className="text-muted">Note</dt><dd className="font-semibold">{t.note}</dd></div>}
        </dl>
        <table className="mt-4 w-full text-sm">
          <thead className="border-b border-line text-left text-xs text-muted uppercase">
            <tr><th className="py-2">Item</th><th className="py-2 text-end">Quantity</th><th className="py-2 text-end">Branch stock after</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {t.movements.map((m) => (
              <tr key={m.id}>
                <td className="py-2 font-semibold">{m.name}</td>
                <td className="py-2 text-end font-bold tabular-nums">{stockQty(m.quantity.toString(), m.unit, m.unitLabel)}</td>
                <td className="py-2 text-end tabular-nums text-muted">{stockQty(m.balanceAfter.toString(), m.unit, m.unitLabel)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-6 text-xs text-muted">Received by (branch): ______________________</p>
      </article>
    </main>
  );
}
