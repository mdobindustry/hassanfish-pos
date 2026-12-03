import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { PageHeader, Table, td, th } from "@/components/ui";
import { dateTime } from "@/lib/dates";
import { pageParam, param, qs } from "@/lib/search-params";
import Link from "next/link";

export const metadata: Metadata = { title: "Audit log" };
const PAGE = 50;

export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  await requirePermission("audit.view");
  const sp = await searchParams;
  const action = param(sp, "action", 60);
  const page = pageParam(sp);
  const where = action ? { action: { startsWith: action } } : {};
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE, include: { actor: { select: { name: true, username: true } } } }),
    db.auditLog.count({ where }),
  ]);
  return (
    <div className="max-w-6xl">
      <PageHeader title="Audit log" description="Sign-ins, settings, users, branches and (from Phase 2) every sale, void and refund. Entries cannot be edited." />
      <form className="mb-4 flex gap-2" role="search">
        <input name="action" defaultValue={action} placeholder="Filter by action, e.g. auth or user" className="h-10 w-72 rounded-lg border border-line bg-white px-3 text-sm" aria-label="Filter by action" />
        <button className="h-10 rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white">Filter</button>
      </form>
      <Table
        head={
          <tr>
            <th className={th}>When</th>
            <th className={th}>Who</th>
            <th className={th}>Action</th>
            <th className={th}>Details</th>
          </tr>
        }
        empty={rows.length === 0 ? <p className="p-8 text-center text-sm text-muted">No entries.</p> : undefined}
      >
        {rows.map((r) => (
          <tr key={r.id}>
            <td className={`${td} whitespace-nowrap text-muted`}>{dateTime.format(r.createdAt)}</td>
            <td className={td}>{r.actor ? `${r.actor.name} (${r.actor.username})` : "System"}</td>
            <td className={`${td} font-mono text-xs`}>{r.action}</td>
            <td className={`${td} max-w-md truncate font-mono text-xs text-muted`}>{r.metadata ? JSON.stringify(r.metadata) : ""}</td>
          </tr>
        ))}
      </Table>
      {total > PAGE && (
        <nav className="mt-4 flex justify-between text-sm" aria-label="Pagination">
          {page > 1 ? <Link href={`/admin/audit${qs({ action, page: page - 1 })}`} className="font-semibold">← Newer</Link> : <span />}
          {page * PAGE < total ? <Link href={`/admin/audit${qs({ action, page: page + 1 })}`} className="font-semibold">Older →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
