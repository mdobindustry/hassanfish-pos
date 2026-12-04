"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { loadPrefs } from "@/features/printing/bluetooth";
import { slipPrintedAction, updateDeliveryAction } from "@/features/delivery/actions";
import { PAY_STATUS_LABEL, SERVICE_LABEL, SERVICES } from "@/features/delivery/schema";
import { escpos, slipLines, type SlipData } from "@/features/printing/receipt-text";
import { SlipPaper } from "@/features/printing/papers";
import { PrintButtons } from "@/features/printing/smart-print";

type Order = {
  id: string;
  status: "PENDING" | "DISPATCHED" | "DELIVERED" | "CANCELLED";
  paymentStatus: "PAID" | "COLLECT" | "UNPAID";
  cashOnDelivery: boolean;
  riderName: string;
  riderPhone: string;
  riderVehicle: string;
  service: string;
  serviceOther: string;
};

/** Print / copy / status, payment and rider updates on one delivery order. */
export function DeliveryControls({ order, slip, riderText, canUpdate }: { order: Order; slip: SlipData; riderText: string; canUpdate: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [rider, setRider] = useState({ riderName: order.riderName, riderPhone: order.riderPhone, riderVehicle: order.riderVehicle, service: order.service, serviceOther: order.serviceOther });
  const [copied, setCopied] = useState(false);
  const [mm, setMm] = useState<58 | 80>(58);
  useEffect(() => {
    // paper width is a per-device setting
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMm(loadPrefs().width === 48 ? 80 : 58);
  }, []);
  const finished = order.status === "DELIVERED" || order.status === "CANCELLED";
  // COD: rider to collect → cash received. Older "unpaid" orders can be marked paid. Advance-paid orders cannot change.
  const payChoices: ["PAID" | "COLLECT" | "UNPAID", string][] = order.cashOnDelivery
    ? [["COLLECT", "Rider to collect"], ["PAID", "Cash received"]]
    : order.paymentStatus === "UNPAID"
      ? [["UNPAID", PAY_STATUS_LABEL.UNPAID], ["PAID", PAY_STATUS_LABEL.PAID]]
      : [];

  const update = (patch: Parameters<typeof updateDeliveryAction>[1], ok: string) =>
    start(async () => {
      const r = await updateDeliveryAction(order.id, patch);
      setMsg(r.ok ? { text: ok } : { text: r.error, error: true });
      if (r.ok) router.refresh();
    });

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-line bg-white p-4">
        <PrintButtons label="Print rider slip" node={(mm) => <SlipPaper data={slip} mm={mm} />} bytes={(w, cut) => escpos(slipLines(slip, w), { cut })} onPrinted={() => void slipPrintedAction(order.id)} />
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(riderText);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
          className="mt-2 h-11 w-full rounded-xl border border-line font-semibold text-navy-900 hover:bg-navy-100"
        >
          {copied ? "Copied — paste it in the rider app / WhatsApp" : "Copy details for rider"}
        </button>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold text-navy-900">Preview slip ({mm} mm)</summary>
          <div className="mt-2 overflow-x-auto rounded-lg bg-offwhite p-3">
            <div className="mx-auto w-fit bg-white shadow" data-testid="slip-preview">
              <SlipPaper data={slip} mm={mm} />
            </div>
          </div>
        </details>
      </section>

      {canUpdate && (
        <section className="space-y-3 rounded-2xl border border-line bg-white p-4">
          <h2 className="font-bold text-navy-900">Update</h2>
          {!finished && (
            <div className="grid grid-cols-2 gap-2">
              {order.status === "PENDING" && (
                <button type="button" disabled={pending} onClick={() => update({ status: "DISPATCHED" }, "Marked as handed to the rider.")} className="h-11 rounded-xl bg-navy-900 font-semibold text-white disabled:opacity-50">
                  Handed to rider
                </button>
              )}
              <button type="button" disabled={pending} onClick={() => update({ status: "DELIVERED" }, "Marked as delivered.")} className="h-11 rounded-xl bg-emerald-700 font-semibold text-white disabled:opacity-50">
                Delivered
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => confirm("Cancel this delivery order? It stays in the records as cancelled.") && update({ status: "CANCELLED" }, "Order cancelled.")}
                className="h-11 rounded-xl border border-brand-red/40 font-semibold text-brand-red disabled:opacity-50"
              >
                Cancel order
              </button>
            </div>
          )}
          <div>
            <p className="text-xs font-bold tracking-wider text-muted uppercase">Payment</p>
            {payChoices.length ? (
              <div className="mt-1 grid grid-cols-2 gap-2">
                {payChoices.map(([p, text]) => (
                  <button key={p} type="button" disabled={pending} aria-pressed={order.paymentStatus === p} onClick={() => update({ paymentStatus: p }, `Payment: ${text}.`)} className="h-11 rounded-lg border border-line px-1 text-sm font-semibold aria-pressed:border-navy-900 aria-pressed:bg-navy-900 aria-pressed:text-white disabled:opacity-50">
                    {text}
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-sm text-emerald-800">Paid in advance. The rider collects the delivery fare only.</p>
            )}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              update(rider, "Rider details saved.");
            }}
            className="space-y-2"
          >
            <p className="text-xs font-bold tracking-wider text-muted uppercase">Rider</p>
            <div className="grid grid-cols-4 gap-1.5">
              {SERVICES.map((s) => (
                <button key={s} type="button" aria-pressed={rider.service === s} onClick={() => setRider((r) => ({ ...r, service: s }))} className="h-10 rounded-lg border border-line text-xs font-semibold aria-pressed:border-navy-900 aria-pressed:bg-navy-900 aria-pressed:text-white">
                  {SERVICE_LABEL[s]}
                </button>
              ))}
            </div>
            {rider.service === "OTHER" && <input aria-label="Service name" placeholder="Service name" value={rider.serviceOther} onChange={(e) => setRider((r) => ({ ...r, serviceOther: e.target.value }))} className="h-10 w-full rounded-lg border border-line px-3" />}
            <div className="grid grid-cols-2 gap-2">
              <input aria-label="Rider name" placeholder="Rider name" value={rider.riderName} onChange={(e) => setRider((r) => ({ ...r, riderName: e.target.value }))} className="h-10 rounded-lg border border-line px-3" />
              <input aria-label="Rider phone" placeholder="Rider phone" inputMode="tel" value={rider.riderPhone} onChange={(e) => setRider((r) => ({ ...r, riderPhone: e.target.value }))} className="h-10 rounded-lg border border-line px-3" />
              <input aria-label="Bike number" placeholder="Bike / vehicle no. (e.g. LEA-1234)" value={rider.riderVehicle} onChange={(e) => setRider((r) => ({ ...r, riderVehicle: e.target.value.toUpperCase() }))} className="col-span-2 h-10 rounded-lg border border-line px-3 uppercase" />
            </div>
            <button type="submit" disabled={pending} className="h-10 w-full rounded-lg border border-navy-900 font-semibold text-navy-900 disabled:opacity-50">
              Save rider
            </button>
          </form>
          {msg && (
            <p role={msg.error ? "alert" : "status"} className={`text-sm ${msg.error ? "font-semibold text-brand-red" : "text-emerald-800"}`}>
              {msg.text}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
