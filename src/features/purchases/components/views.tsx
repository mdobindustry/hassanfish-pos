import Link from "next/link";
import type { ReactNode } from "react";
import { Badge, Table, td, th } from "@/components/ui";
import { dateTime } from "@/lib/dates";
import { d, formatRs } from "@/lib/calculations/money";
import { qs } from "@/lib/search-params";
import { bulkQty, purchaseNo, type BulkUnitKey } from "../units";

/** "← Newer · page 2 of 5 · Older →". */
export function Pager({ path, params, page, total, pageSize }: { path: string; params: Record<string, string | undefined>; page: number; total: number; pageSize: number }) {
  if (total <= pageSize) return null;
  const pages = Math.ceil(total / pageSize);
  return (
    <nav aria-label="Pages" className="mt-3 flex items-center justify-between text-sm print:hidden">
      {page > 1 ? <Link href={`${path}${qs({ ...params, page: page - 1 })}`} className="font-semibold">← Newer</Link> : <span />}
      <span className="text-muted">
        Page {page} of {pages} · {total} records
      </span>
      {page < pages ? <Link href={`${path}${qs({ ...params, page: page + 1 })}`} className="font-semibold">Older →</Link> : <span />}
    </nav>
  );
}

export type PurchaseRow = {
  id: string;
  number: number;
  purchasedAt: Date;
  supplier: string | null;
  quantity: { toString(): string };
  unit: BulkUnitKey;
  rate: { toString(): string };
  expenses: { toString(): string };
  grandTotal: { toString(): string };
  returnedQty: { toString(): string };
  returnedAmount: { toString(): string };
  voidedAt: Date | null;
  editCount: number;
  item: { id: string; name: string };
  createdBy: { name: string };
};

export function PurchaseStatus({ p }: { p: Pick<PurchaseRow, "voidedAt" | "returnedQty" | "editCount"> }) {
  if (p.voidedAt) return <Badge tone="red">Cancelled</Badge>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {d(p.returnedQty.toString()).greaterThan(0) && <Badge tone="amber">Part returned</Badge>}
      {p.editCount > 0 && <Badge tone="gray">Corrected</Badge>}
      {d(p.returnedQty.toString()).isZero() && p.editCount === 0 && <Badge tone="green">Recorded</Badge>}
    </span>
  );
}

/** Purchases table (cards on phones). `link` = false for the printed report. */
export function PurchaseTable({ rows, link = true, empty, foot }: { rows: PurchaseRow[]; link?: boolean; empty?: ReactNode; foot?: ReactNode }) {
  return (
    <Table
      head={
        <tr>
          <th className={th}>No. / date</th>
          <th className={th}>Item</th>
          <th className={th}>Supplier</th>
          <th className={`${th} text-end`}>Quantity × rate</th>
          <th className={`${th} text-end`}>Expenses</th>
          <th className={`${th} text-end`}>Total</th>
          <th className={th}>Status</th>
        </tr>
      }
      empty={rows.length === 0 ? <p className="p-6 text-center text-sm text-muted">{empty ?? "No purchases found."}</p> : undefined}
    >
      {rows.map((p) => (
        <tr key={p.id} className={p.voidedAt ? "opacity-60" : ""} data-testid="purchase-row">
          <td className={td} data-label="No. / date">
            {link ? (
              <Link href={`/admin/purchases/${p.id}`} className="font-bold text-navy-900 hover:underline">
                {purchaseNo(p.number)}
              </Link>
            ) : (
              <b>{purchaseNo(p.number)}</b>
            )}
            <span className="block text-xs text-muted">{dateTime.format(p.purchasedAt)}</span>
          </td>
          <td className={td} data-label="Item">
            {link ? <Link href={`/admin/purchases/items/${p.item.id}`} className="font-semibold hover:underline">{p.item.name}</Link> : p.item.name}
          </td>
          <td className={td} data-label="Supplier">{p.supplier ?? <span className="text-muted">—</span>}</td>
          <td className={`${td} text-end tabular-nums`} data-label="Quantity × rate">
            {bulkQty(p.quantity.toString(), p.unit)} × {formatRs(p.rate.toString())}
            {d(p.returnedQty.toString()).greaterThan(0) && <span className="block text-xs text-amber-800">returned {bulkQty(p.returnedQty.toString(), p.unit)} ({formatRs(p.returnedAmount.toString())})</span>}
          </td>
          <td className={`${td} text-end tabular-nums`} data-label="Expenses">{formatRs(p.expenses.toString())}</td>
          <td className={`${td} text-end font-bold tabular-nums`} data-label="Total">{formatRs(p.grandTotal.toString())}</td>
          <td className={td} data-label="Status">
            <PurchaseStatus p={p} />
          </td>
        </tr>
      ))}
      {foot}
    </Table>
  );
}

export function Stat({ label, value, hint, testId }: { label: string; value: ReactNode; hint?: ReactNode; testId?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 shadow-[var(--shadow-card)]" data-testid={testId}>
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</p>
      <p className="mt-1 text-xl font-extrabold text-navy-900 tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}
