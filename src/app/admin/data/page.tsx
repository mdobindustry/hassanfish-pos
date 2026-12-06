import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { PageHeader } from "@/components/ui";
import { dataCounts } from "@/features/data/cleanup";
import { DataCleanup } from "@/features/data/components/data-cleanup";
import { dateTime, startOfPktDay } from "@/lib/dates";
import Link from "next/link";

export const metadata: Metadata = { title: "Data management" };

const pktDay = (t: number) => new Date(t + 5 * 3600000).toISOString().slice(0, 10);

export default async function DataPage() {
  await requirePermission("data.manage");
  const [c, branches, recent] = await Promise.all([
    dataCounts(),
    db.branch.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.auditLog.findMany({ where: { action: { startsWith: "data." } }, orderBy: { createdAt: "desc" }, take: 8, include: { actor: { select: { name: true } } } }),
  ]);
  const now = startOfPktDay().getTime() + 3600000;
  const stat = (label: string, n: number, hint?: string) => (
    <div className="rounded-xl border border-line bg-white px-4 py-3">
      <p className="text-xs font-semibold text-muted uppercase">{label}</p>
      <p className="text-xl font-bold text-navy-900 tabular-nums">{n.toLocaleString("en-PK")}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Data management" description="See what is stored, download a backup, and delete old sales and delivery records safely." />
      <section aria-labelledby="stored-h">
        <h2 id="stored-h" className="mb-2 font-bold text-navy-900">Stored records</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 [&>*]:min-w-0">
          {stat("Sales invoices", c.sales, c.oldest ? `since ${dateTime.format(c.oldest)}` : undefined)}
          {stat("Invoice lines", c.saleItems)}
          {stat("Payments", c.payments)}
          {stat("Returns", c.refunds)}
          {stat("Delivery orders", c.deliveries)}
          {stat("Invoice edits", c.edits)}
          {stat("Stock history", c.movements)}
          {stat("Stock transfers", c.transfers)}
          {stat("Waiting-order tickets", c.tickets)}
          {stat("Hotel / restaurant accounts", c.accounts, "never deleted")}
          {stat("Account orders", c.accountOrders, "never deleted")}
          {stat("Account payments", c.accountPayments, "never deleted")}
          {stat("Audit log", c.audit, "never deleted")}
        </div>
        <p className="mt-3 text-sm text-muted">
          Protected (never deleted here): {c.users} user(s), {c.branches} branch(es), {c.products} product(s), {c.categories} categor{c.categories === 1 ? "y" : "ies"}, prices, settings and current stock levels.
        </p>
      </section>

      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5" aria-labelledby="backup-h">
        <h2 id="backup-h" className="text-lg font-bold text-navy-900">Backup</h2>
        <p className="mt-1 text-sm text-muted">A JSON file with every invoice, payment, return, edit, delivery order and stock record, plus branches, products, prices, users (no passwords) and settings. Keep it safe before deleting anything.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href="/admin/data/backup" download className="inline-flex h-10 items-center rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white hover:bg-navy-800" data-testid="backup-all">Download full backup</a>
          <a href={`/admin/data/backup?from=${pktDay(now - 30 * 86400000)}&to=${pktDay(now)}`} download className="inline-flex h-10 items-center rounded-lg border border-line px-4 text-sm font-semibold text-navy-900 hover:border-navy-700">Last 30 days</a>
        </div>
        <p className="mt-2 text-xs text-muted">The database host (Neon / Vercel Postgres) also keeps its own point-in-time history; this file is an extra copy you control.</p>
      </section>

      <DataCleanup branches={branches} today={pktDay(now)} monthAgo={pktDay(now - 30 * 86400000)} />

      {recent.length > 0 && (
        <section aria-labelledby="log-h">
          <h2 id="log-h" className="mb-2 font-bold text-navy-900">Recent backups and deletions</h2>
          <ul className="divide-y divide-line rounded-xl border border-line bg-white text-sm">
            {recent.map((r) => {
              const m = (r.metadata ?? {}) as Record<string, unknown>;
              return (
                <li key={r.id} className="px-4 py-2">
                  <span className="font-semibold">{r.action === "data.backup" ? "Backup downloaded" : r.action === "data.delete_all" ? "Full clean-up" : "Records deleted"}</span> · {dateTime.format(r.createdAt)} · {r.actor?.name ?? "—"}
                  {r.action !== "data.backup" && <span className="text-muted"> · {String(m.sales ?? 0)} invoice(s), {String(m.deliveries ?? 0)} order(s)</span>}
                </li>
              );
            })}
          </ul>
          <Link href="/admin/audit?action=data." className="mt-2 inline-block text-sm font-semibold text-navy-900 underline">Full log</Link>
        </section>
      )}
    </div>
  );
}
