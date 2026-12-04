import Link from "next/link";
import { Badge, Table, td, th } from "@/components/ui";
import { formatRs } from "@/lib/calculations/money";
import { dateTime } from "@/lib/dates";

type Row = { id: string; receiptNo: string; createdAt: Date; status: string; grandTotal: { toString(): string }; branch: { code: string }; cashier: { name: string }; _count: { items: number }; editCount?: number };

const tone = { COMPLETED: "green", PARTIALLY_REFUNDED: "amber", REFUNDED: "gray", VOIDED: "red" } as const;

export function SalesTable({ rows, showBranch }: { rows: Row[]; showBranch: boolean }) {
  return (
    <Table
      head={
        <tr>
          <th className={th}>Receipt</th>
          <th className={th}>Time</th>
          {showBranch && <th className={th}>Branch</th>}
          <th className={th}>Cashier</th>
          <th className={th}>Items</th>
          <th className={`${th} text-end`}>Total</th>
          <th className={th}>Status</th>
        </tr>
      }
      empty={rows.length === 0 ? <p className="p-8 text-center text-sm text-muted">No bills found.</p> : undefined}
    >
      {rows.map((s) => (
        <tr key={s.id} className="hover:bg-offwhite">
          <td className={td}>
            <Link href={`/sales/${s.id}`} className="font-mono font-semibold text-navy-900 hover:underline">{s.receiptNo}</Link>
          </td>
          <td className={`${td} whitespace-nowrap text-muted`}>{dateTime.format(s.createdAt)}</td>
          {showBranch && <td className={td}>{s.branch.code}</td>}
          <td className={td}>{s.cashier.name}</td>
          <td className={td}>{s._count.items}</td>
          <td className={`${td} text-end font-semibold tabular-nums`}>{formatRs(s.grandTotal.toString())}</td>
          <td className={td}>
            <Badge tone={tone[s.status as keyof typeof tone] ?? "gray"}>{s.status.replace("_", " ").toLowerCase()}</Badge>
            {!!s.editCount && <span className="ms-1"><Badge tone="blue">edited</Badge></span>}
          </td>
        </tr>
      ))}
    </Table>
  );
}
