import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { ActiveBadge, LinkButton, PageHeader, Table, td, th } from "@/components/ui";

export const metadata: Metadata = { title: "Branches" };

export default async function BranchesPage() {
  await requirePermission("branch.manage");
  const branches = await db.branch.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }], include: { _count: { select: { users: true } } } });
  return (
    <div className="max-w-5xl">
      <PageHeader title="Branches" description="Each branch has its own receipt numbers, prices, printers and cashiers." actions={<LinkButton href="/admin/branches/new">Add branch</LinkButton>} />
      <Table
        head={
          <tr>
            <th className={th}>Branch</th>
            <th className={th}>Code</th>
            <th className={th}>City</th>
            <th className={th}>Staff</th>
            <th className={th}>Receipts issued</th>
            <th className={th}>Status</th>
          </tr>
        }
        empty={branches.length === 0 ? <p className="p-8 text-center text-sm text-muted">No branches yet. Add your first branch to start selling.</p> : undefined}
      >
        {branches.map((b) => (
          <tr key={b.id} className="hover:bg-offwhite">
            <td className={td}>
              <Link href={`/admin/branches/${b.id}`} className="font-semibold text-navy-900 hover:underline">{b.name}</Link>
            </td>
            <td className={`${td} font-mono`}>{b.code}</td>
            <td className={td}>{b.city}</td>
            <td className={td}>{b._count.users}</td>
            <td className={td}>{b.receiptCounter}</td>
            <td className={td}><ActiveBadge active={b.isActive} /></td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
