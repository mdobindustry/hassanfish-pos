import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { param } from "@/lib/search-params";
import { d, formatRs } from "@/lib/calculations/money";
import { ActiveBadge, Badge, LinkButton, Notice, PageHeader, Table, td, th } from "@/components/ui";
import { FilterPanel } from "@/components/ui/filter-panel";
import { listAccounts } from "@/features/accounts/service";
import { accountNo, KIND_LABEL, niceDay } from "@/features/accounts/format";
import { BalanceText, StatCard } from "@/features/accounts/components/bits";

export const metadata: Metadata = { title: "Hotel & restaurant accounts" };
export const dynamic = "force-dynamic";

export default async function AccountsPage({ searchParams }: PageProps<"/admin/accounts">) {
  const user = await requirePermission("accounts.view");
  const sp = await searchParams;
  const q = param(sp, "q") ?? "";
  const status = param(sp, "status") ?? "active";
  const rows = await listAccounts({ q, status });
  const outstanding = rows.reduce((s, r) => (d(r.balance).greaterThan(0) ? s.plus(r.balance) : s), d(0));
  const advance = rows.reduce((s, r) => (d(r.balance).lessThan(0) ? s.plus(d(r.balance).abs()) : s), d(0));
  const owing = rows.filter((r) => d(r.balance).greaterThan(0)).length;
  const sel = "mt-1 h-10 w-full rounded-lg border border-line bg-white px-2 text-sm text-ink";
  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Hotel & Restaurant Accounts"
        description="Credit customers: daily orders, payments and the balance they owe."
        actions={
          <>
            <LinkButton href="/admin/accounts/reports" variant="outline">Reports</LinkButton>
            {can(user, "accounts.manage") && <LinkButton href="/admin/accounts/new">Add account</LinkButton>}
          </>
        }
      />
      {param(sp, "deleted") && <Notice>Account deleted.</Notice>}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Accounts shown" value={String(rows.length)} />
        <StatCard label="Total outstanding" value={formatRs(outstanding.toFixed(2))} tone="red" testId="total-outstanding" />
        <StatCard label="Accounts owing" value={String(owing)} />
        <StatCard label="Advance held" value={formatRs(advance.toFixed(2))} tone="green" />
      </div>
      <FilterPanel active={(q ? 1 : 0) + (status !== "active" ? 1 : 0)} label="Search">
        <form role="search" aria-label="Find account" className="mb-4 grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-[1fr_200px_auto]">
          <label className="text-xs font-semibold text-muted">
            Search
            <input name="q" defaultValue={q} placeholder="Name, owner, phone, area or HR-0001" className={sel} />
          </label>
          <label className="text-xs font-semibold text-muted">
            Status
            <select name="status" defaultValue={status} className={sel}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="archived">Archived</option>
              <option value="current">Active &amp; inactive</option>
              <option value="all">All (incl. archived)</option>
            </select>
          </label>
          <button className="mt-auto h-10 rounded-lg bg-navy-900 px-5 text-sm font-semibold text-white hover:bg-navy-800">Search</button>
        </form>
      </FilterPanel>
      <Table
        head={
          <tr>
            <th className={th}>Account</th>
            <th className={th}>Contact</th>
            <th className={th}>Branch</th>
            <th className={`${th} text-end`}>Purchases</th>
            <th className={`${th} text-end`}>Paid</th>
            <th className={`${th} text-end`}>Balance</th>
            <th className={th}>Last order</th>
            <th className={th}>Status</th>
          </tr>
        }
        empty={
          rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted">{q ? "No account matches your search." : "No accounts yet. Add your first hotel or restaurant."}</p>
          ) : undefined
        }
      >
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-offwhite" data-testid="account-row">
            <td className={td}>
              <Link href={`/admin/accounts/${r.id}`} className="font-semibold text-navy-900 hover:underline">
                {r.name}
              </Link>
              <span className="block text-xs text-muted">
                <span className="font-mono">{accountNo(r.number)}</span> · {KIND_LABEL[r.kind]}
              </span>
            </td>
            <td className={td}>
              {r.contactName ?? "—"}
              {r.phone && <span className="block text-xs text-muted">{r.phone}</span>}
            </td>
            <td className={td}>{r.branch?.code ?? "—"}</td>
            <td className={`${td} text-end tabular-nums`}>{formatRs(r.purchases)}</td>
            <td className={`${td} text-end tabular-nums`}>{formatRs(r.paid)}</td>
            <td className={`${td} text-end`}>
              <BalanceText value={r.balance} />
            </td>
            <td className={`${td} text-muted`}>{r.lastOrder ? niceDay(r.lastOrder) : "—"}</td>
            <td className={td}>
              {r.archivedAt ? <Badge tone="gray">Archived</Badge> : <ActiveBadge active={r.isActive} />}
            </td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
