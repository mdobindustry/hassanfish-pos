import Link from "next/link";
import { Badge, Table, td, th } from "@/components/ui";
import { formatRs } from "@/lib/calculations/money";
import { dateTime } from "@/lib/dates";
import { PAY_STATUS_LABEL, serviceName, STATUS_LABEL } from "@/features/delivery/schema";

type Row = {
  id: string;
  orderNo: string;
  createdAt: Date;
  customerName: string;
  customerPhone: string;
  address: string;
  service: string;
  serviceOther: string | null;
  riderName: string | null;
  riderVehicle: string | null;
  status: keyof typeof STATUS_LABEL;
  paymentStatus: keyof typeof PAY_STATUS_LABEL;
  grandTotal: { toString(): string };
  branch: { code: string };
};

export const statusTone = { PENDING: "amber", DISPATCHED: "blue", DELIVERED: "green", CANCELLED: "gray" } as const;
export const payTone = { PAID: "green", COLLECT: "amber", UNPAID: "red" } as const;

export function DeliveryTable({ rows, showBranch }: { rows: Row[]; showBranch: boolean }) {
  return (
    <Table
      head={
        <tr>
          <th className={th}>Order</th>
          <th className={th}>Customer</th>
          <th className={th}>Service / rider</th>
          {showBranch && <th className={th}>Branch</th>}
          <th className={`${th} text-end`}>Total</th>
          <th className={th}>Payment</th>
          <th className={th}>Status</th>
        </tr>
      }
      empty={rows.length === 0 ? <p className="p-8 text-center text-sm text-muted">No delivery orders found.</p> : undefined}
    >
      {rows.map((o) => (
        <tr key={o.id} className="hover:bg-offwhite">
          <td className={td}>
            <Link href={`/deliveries/${o.id}`} className="font-mono font-semibold text-navy-900 hover:underline">
              {o.orderNo}
            </Link>
            <span className="block text-xs text-muted">{dateTime.format(o.createdAt)}</span>
          </td>
          <td className={td}>
            <span className="font-semibold">{o.customerName}</span>
            <span className="block text-xs text-muted">{o.customerPhone}</span>
            <span className="block max-w-[16rem] truncate text-xs text-muted">{o.address}</span>
          </td>
          <td className={td}>
            {serviceName(o.service, o.serviceOther)}
            {(o.riderName || o.riderVehicle) && <span className="block text-xs text-muted">{[o.riderName, o.riderVehicle].filter(Boolean).join(" · ")}</span>}
          </td>
          {showBranch && <td className={td}>{o.branch.code}</td>}
          <td className={`${td} text-end font-semibold tabular-nums`}>{formatRs(o.grandTotal.toString())}</td>
          <td className={td}>
            <Badge tone={payTone[o.paymentStatus]}>{PAY_STATUS_LABEL[o.paymentStatus]}</Badge>
          </td>
          <td className={td}>
            <Badge tone={statusTone[o.status]}>{STATUS_LABEL[o.status]}</Badge>
          </td>
        </tr>
      ))}
    </Table>
  );
}
