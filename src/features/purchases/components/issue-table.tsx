import Link from "next/link";
import { Badge, Table, td, th } from "@/components/ui";
import { dateTime } from "@/lib/dates";
import { stockQty } from "@/features/inventory/units";
import { DESTINATION_LABEL } from "../queries";
import { bulkQty, issueNo, type BulkUnitKey } from "../units";

type Row = {
  id: string;
  number: number;
  issuedAt: Date;
  quantity: { toString(): string };
  unit: BulkUnitKey;
  destination: string;
  outputQuantity: { toString(): string } | null;
  variantId: string | null;
  cancelledAt: Date | null;
  notes: string | null;
  item: { id: string; name: string };
  branch: { name: string } | null;
  product: { name: string; unit: "KG" | "GRAM" | "PIECE" | "PACKET" | "BOX" | "DOZEN" | "CUSTOM"; unitLabel: string | null; variants: { id: string; name: string }[] } | null;
  createdBy: { name: string };
};

export const readyName = (r: Pick<Row, "product" | "variantId">) => (r.product ? `${r.product.name}${r.variantId ? ` — ${r.product.variants.find((v) => v.id === r.variantId)?.name ?? ""}` : ""}` : null);

export function IssueTable({ rows, link = true }: { rows: Row[]; link?: boolean }) {
  return (
    <Table
      head={
        <tr>
          <th className={th}>No. / date</th>
          <th className={th}>Raw item</th>
          <th className={`${th} text-end`}>Issued</th>
          <th className={th}>Went to</th>
          <th className={`${th} text-end`}>Ready output</th>
          <th className={th}>By</th>
        </tr>
      }
      empty={rows.length === 0 ? <p className="p-6 text-center text-sm text-muted">No issues found.</p> : undefined}
    >
      {rows.map((r) => (
        <tr key={r.id} className={r.cancelledAt ? "opacity-60" : ""} data-testid="issue-row">
          <td className={td} data-label="No. / date">
            {link ? (
              <Link href={`/admin/purchases/issues/${r.id}`} className="font-bold text-navy-900 hover:underline">
                {issueNo(r.number)}
              </Link>
            ) : (
              <b>{issueNo(r.number)}</b>
            )}
            {r.cancelledAt && <> <Badge tone="red">Cancelled</Badge></>}
            <span className="block text-xs text-muted">{dateTime.format(r.issuedAt)}</span>
          </td>
          <td className={td} data-label="Raw item">{r.item.name}</td>
          <td className={`${td} text-end font-bold tabular-nums`} data-label="Issued">{bulkQty(r.quantity.toString(), r.unit)}</td>
          <td className={td} data-label="Went to">
            {r.destination === "BRANCH" && r.branch ? r.branch.name : DESTINATION_LABEL[r.destination]}
            {readyName(r) && <span className="block text-xs text-muted">as {readyName(r)}</span>}
          </td>
          <td className={`${td} text-end tabular-nums`} data-label="Ready output">{r.outputQuantity ? (r.product ? stockQty(r.outputQuantity.toString(), r.product.unit, r.product.unitLabel) : r.outputQuantity.toString()) : "—"}</td>
          <td className={td} data-label="By">
            {r.createdBy.name}
            {r.notes && <span className="block text-xs text-muted">{r.notes}</span>}
          </td>
        </tr>
      ))}
    </Table>
  );
}
