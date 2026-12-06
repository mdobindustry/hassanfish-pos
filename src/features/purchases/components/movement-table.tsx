import Link from "next/link";
import { Badge, Table, td, th } from "@/components/ui";
import { dateTime } from "@/lib/dates";
import { d } from "@/lib/calculations/money";
import { RAW_MOVE_LABEL, RAW_MOVE_TONE } from "../queries";
import { baseUnitOf, bulkQty, issueNo, purchaseNo, rawStockText, type BulkUnitKey } from "../units";

type Row = { id: string; type: string; quantity: { toString(): string }; balanceAfter: { toString(): string }; reason: string | null; createdAt: Date; createdBy: { name: string }; purchase?: { id: string; number: number } | null; issue?: { id: string; number: number } | null };

/** Raw stock movements: every purchase, issue, return and correction, with the balance after it. */
export function MovementTable({ rows, unit, showRef = true }: { rows: Row[]; unit: BulkUnitKey; showRef?: boolean }) {
  const b = baseUnitOf(unit);
  return (
    <Table
      head={
        <tr>
          <th className={th}>When</th>
          <th className={th}>What</th>
          <th className={`${th} text-end`}>Change</th>
          <th className={`${th} text-end`}>Balance after</th>
          <th className={th}>By / note</th>
        </tr>
      }
      empty={rows.length === 0 ? <p className="p-6 text-center text-sm text-muted">No movements yet.</p> : undefined}
    >
      {rows.map((m) => {
        const q = d(m.quantity.toString());
        return (
          <tr key={m.id} data-testid="raw-movement">
            <td className={td} data-label="When">{dateTime.format(m.createdAt)}</td>
            <td className={td} data-label="What">
              <Badge tone={RAW_MOVE_TONE[m.type]}>{RAW_MOVE_LABEL[m.type] ?? m.type}</Badge>
              {showRef && m.purchase && (
                <Link href={`/admin/purchases/${m.purchase.id}`} className="ms-2 font-semibold hover:underline">
                  {purchaseNo(m.purchase.number)}
                </Link>
              )}
              {showRef && m.issue && (
                <Link href={`/admin/purchases/issues/${m.issue.id}`} className="ms-2 font-semibold hover:underline">
                  {issueNo(m.issue.number)}
                </Link>
              )}
            </td>
            <td className={`${td} text-end font-bold tabular-nums ${q.isNegative() ? "text-brand-red" : "text-emerald-700"}`} data-label="Change">
              {q.isNegative() ? "−" : "+"}
              {bulkQty(q.abs(), b)}
            </td>
            <td className={`${td} text-end tabular-nums`} data-label="Balance after">{rawStockText(m.balanceAfter.toString(), unit)}</td>
            <td className={td} data-label="By / note">
              {m.createdBy.name}
              {m.reason && <span className="block text-xs text-muted">{m.reason}</span>}
            </td>
          </tr>
        );
      })}
    </Table>
  );
}
