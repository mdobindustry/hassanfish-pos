import Link from "next/link";
import { Badge, Table, td, th } from "@/components/ui";
import { dateTime } from "@/lib/dates";
import { stockQty } from "@/features/inventory/units";
import { MOVEMENT_LABEL, MOVEMENT_TONE, type listMovements } from "@/features/inventory/queries";

type Row = Awaited<ReturnType<typeof listMovements>>["rows"][number];

function Ref({ m, saleHref }: { m: Row; saleHref: (id: string) => string }) {
  if (m.transfer) return <Link href={`/transfers/${m.transfer.id}`} className="font-mono font-semibold text-navy-900 underline">{m.transfer.transferNo}</Link>;
  if (m.sale) return <Link href={saleHref(m.sale.id)} className="font-mono text-navy-900 underline">{m.sale.receiptNo}</Link>;
  if (m.returnOf) return <Link href={saleHref(m.returnOf.id)} className="font-mono text-navy-900 underline">{m.returnOf.receiptNo}</Link>;
  if (m.edit?.sale) return <Link href={saleHref(m.edit.sale.id)} className="font-mono text-navy-900 underline">{m.edit.sale.receiptNo} · edit {m.edit.editNo}</Link>;
  if (m.edit?.deliveryOrder) return <Link href={`/deliveries/${m.edit.deliveryOrder.id}`} className="font-mono text-navy-900 underline">{m.edit.deliveryOrder.orderNo} · edit {m.edit.editNo}</Link>;
  if (m.deliveryOrder) return <Link href={`/deliveries/${m.deliveryOrder.id}`} className="font-mono text-navy-900 underline">{m.deliveryOrder.orderNo}</Link>;
  return <span className="text-muted">—</span>;
}

/** Stock movement history: every receipt, sale, cancellation, return and correction. */
export function MovementsTable({ rows, showBranch, saleHref = (id) => `/sales/${id}` }: { rows: Row[]; showBranch: boolean; saleHref?: (id: string) => string }) {
  return (
    <Table
      head={
        <tr>
          <th className={th}>Date</th>
          {showBranch && <th className={th}>Branch</th>}
          <th className={th}>Item</th>
          <th className={th}>Movement</th>
          <th className={`${th} text-end`}>Quantity</th>
          <th className={`${th} text-end`}>Stock after</th>
          <th className={th}>Reference</th>
          <th className={th}>By / reason</th>
        </tr>
      }
      empty={rows.length === 0 ? <p className="p-8 text-center text-sm text-muted">No stock movements found.</p> : undefined}
    >
      {rows.map((m) => {
        const q = Number(m.quantity.toString());
        return (
          <tr key={m.id}>
            <td className={`${td} text-xs whitespace-nowrap`}>{dateTime.format(m.createdAt)}</td>
            {showBranch && <td className={td}>{m.branch.code}</td>}
            <td className={`${td} font-semibold`}>{m.name}</td>
            <td className={td}><Badge tone={MOVEMENT_TONE[m.type]}>{MOVEMENT_LABEL[m.type]}</Badge></td>
            <td className={`${td} text-end font-bold tabular-nums ${q < 0 ? "text-brand-red" : "text-emerald-700"}`}>
              {q > 0 ? "+" : ""}
              {stockQty(m.quantity.toString(), m.unit, m.unitLabel)}
            </td>
            <td className={`${td} text-end tabular-nums`}>{stockQty(m.balanceAfter.toString(), m.unit, m.unitLabel)}</td>
            <td className={td}><Ref m={m} saleHref={saleHref} /></td>
            <td className={`${td} text-xs`}>
              {m.createdBy.name}
              {m.reason && <span className="block text-muted">{m.reason}</span>}
            </td>
          </tr>
        );
      })}
    </Table>
  );
}
