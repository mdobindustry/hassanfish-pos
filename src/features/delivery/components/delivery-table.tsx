import Link from "next/link";
import { Badge, Table, td, th } from "@/components/ui";
import { formatRs } from "@/lib/calculations/money";
import { dateTime } from "@/lib/dates";
import { methodLabel } from "@/lib/payment-methods";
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
  paymentMethod: string;
  paymentStatus: keyof typeof PAY_STATUS_LABEL;
  grandTotal: { toString(): string };
  deliveryFare: { toString(): string };
  collectAmount: { toString(): string };
  cashOnDelivery: boolean;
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
          <th className={`${th} text-end`}>Order / fare</th>
          <th className={`${th} text-end`}>Rider collects</th>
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
            {o.customerName && <span className="block font-semibold">{o.customerName}</span>}
            <span className={o.customerName ? "block text-xs text-muted" : "block font-semibold"}>{o.customerPhone}</span>
            <span className="block max-w-[16rem] truncate text-xs text-muted">{o.address}</span>
          </td>
          <td className={td}>
            {serviceName(o.service, o.serviceOther)}
            {(o.riderName || o.riderVehicle) && <span className="block text-xs text-muted">{[o.riderName, o.riderVehicle].filter(Boolean).join(" · ")}</span>}
          </td>
          {showBranch && <td className={td}>{o.branch.code}</td>}
          <td className={`${td} text-end tabular-nums`}>
            <span className="font-semibold">{formatRs(o.grandTotal.toString())}</span>
            <span className="block text-xs text-muted">fare {formatRs(o.deliveryFare.toString())}</span>
          </td>
          <td className={`${td} text-end font-semibold tabular-nums`}>
            {formatRs(o.collectAmount.toString())}
            <span className="block text-xs font-normal text-muted">{o.cashOnDelivery ? "order + fare" : "fare only"}</span>
          </td>
          <td className={td}>
            <Badge tone={payTone[o.paymentStatus]}>{o.cashOnDelivery && o.paymentStatus === "PAID" ? "Cash received" : PAY_STATUS_LABEL[o.paymentStatus]}</Badge>
            <span className="mt-0.5 block text-xs text-muted">{o.cashOnDelivery ? "COD" : methodLabel(o.paymentMethod)}</span>
          </td>
          <td className={td}>
            <Badge tone={statusTone[o.status]}>{STATUS_LABEL[o.status]}</Badge>
          </td>
        </tr>
      ))}
    </Table>
  );
}
