import "server-only";
import { db } from "@/lib/db/client";
import { dateTime } from "@/lib/dates";
import { formatQty, formatRs } from "@/lib/calculations/money";
import { methodLabel } from "@/lib/payment-methods";

type Snap = {
  items?: { name: string; quantity: string; unitPrice: string; lineTotal?: string }[];
  grandTotal?: string;
  discount?: string;
  payments?: { method: string; amount: string }[];
  payment?: { method: string; status: string; cashOnDelivery: boolean };
  deliveryFare?: string;
  collectAmount?: string;
  [k: string]: unknown;
};

export async function getEdits(where: { saleId: string } | { deliveryOrderId: string }) {
  return db.invoiceEdit.findMany({ where, orderBy: { editNo: "desc" }, include: { editedBy: { select: { name: true, username: true } } } });
}

const itemsText = (s: Snap) => (s.items ?? []).map((i) => `${i.name} × ${formatQty(i.quantity)}`).join(", ");
const FIELD: Record<string, string> = {
  customerName: "Customer",
  customerPhone: "Phone",
  receiverPhone: "Receiver phone",
  address: "Address",
  locationUrl: "Location",
  service: "Service",
  serviceOther: "Service name",
  riderName: "Rider",
  riderPhone: "Rider phone",
  riderVehicle: "Bike no.",
  pickupAddress: "Pickup",
  pickupLocationUrl: "Pickup location",
  note: "Note",
};

/** What changed in one edit, as short "before → after" rows. */
export function diffRows(before: Snap, after: Snap): { label: string; before: string; after: string }[] {
  const rows: { label: string; before: string; after: string }[] = [];
  const push = (label: string, b: string, a: string) => b !== a && rows.push({ label, before: b || "—", after: a || "—" });
  push("Items", itemsText(before), itemsText(after));
  push("Discount", before.discount ? formatRs(before.discount) : "", after.discount ? formatRs(after.discount) : "");
  push("Total", before.grandTotal ? formatRs(before.grandTotal) : "", after.grandTotal ? formatRs(after.grandTotal) : "");
  const pays = (s: Snap) => (s.payments ?? []).map((p) => `${methodLabel(p.method)} ${formatRs(p.amount)}`).join(" + ");
  push("Payment", pays(before), pays(after));
  const mode = (s: Snap) => (s.payment ? `${s.payment.cashOnDelivery ? "Cash on delivery" : methodLabel(s.payment.method)} (${s.payment.status === "COLLECT" ? "to collect" : "paid"})` : "");
  push("Payment", mode(before), mode(after));
  push("Delivery fare", before.deliveryFare ? formatRs(before.deliveryFare) : "", after.deliveryFare ? formatRs(after.deliveryFare) : "");
  push("Rider collects", before.collectAmount ? formatRs(before.collectAmount) : "", after.collectAmount ? formatRs(after.collectAmount) : "");
  for (const [k, label] of Object.entries(FIELD)) push(label, String(before[k] ?? ""), String(after[k] ?? ""));
  return rows;
}

export async function EditHistory({ where }: { where: { saleId: string } | { deliveryOrderId: string } }) {
  const edits = await getEdits(where);
  if (edits.length === 0) return null;
  return (
    <section className="mx-auto mt-6 max-w-xl rounded-2xl border border-line bg-white p-4 print:hidden" aria-labelledby="edit-history" data-testid="edit-history">
      <h2 id="edit-history" className="font-bold text-navy-900">Edit history</h2>
      <ol className="mt-2 divide-y divide-line">
        {edits.map((e) => (
          <li key={e.id} className="py-3 text-sm">
            <p>
              <span className="font-semibold text-navy-900">Edit {e.editNo}</span> · {dateTime.format(e.createdAt)} · {e.editedBy.name}
            </p>
            <p className="mt-0.5 text-muted">Reason: {e.reason}</p>
            <table className="mt-2 w-full text-xs">
              <thead className="text-left text-muted">
                <tr>
                  <th className="w-28 py-1 pr-2 font-semibold"> </th>
                  <th className="py-1 pr-2 font-semibold">Before</th>
                  <th className="py-1 font-semibold">After</th>
                </tr>
              </thead>
              <tbody>
                {diffRows(e.before as Snap, e.after as Snap).map((r, i) => (
                  <tr key={i} className="border-t border-line align-top">
                    <th scope="row" className="py-1 pr-2 text-left font-semibold">{r.label}</th>
                    <td className="py-1 pr-2 break-words text-muted line-through decoration-muted/50">{r.before}</td>
                    <td className="py-1 break-words">{r.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </li>
        ))}
      </ol>
    </section>
  );
}
