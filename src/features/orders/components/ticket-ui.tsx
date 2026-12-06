"use client";

import { useEffect, useState } from "react";
import { Dialog } from "@/components/ui/sheet-dialog";
import { formatQty, formatRs } from "@/lib/calculations/money";
import { ReceiptPaper } from "@/features/printing/papers";
import { PrintButtons } from "@/features/printing/smart-print";
import { escpos, receiptLines, type ReceiptData } from "@/features/printing/receipt-text";
import type { TicketView } from "@/features/orders/service";
import type { PrintInfo } from "@/features/billing/components/till";

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Karachi" });
export const ticketNo = (n: number) => `#${String(n).padStart(4, "0")}`;

/** Order slip (not a bill): what the order taker hands to the counter / kitchen / customer. */
export function ticketReceipt(t: TicketView, info: PrintInfo): ReceiptData {
  const rs = (v: string) => formatRs(v, { symbol: false });
  return {
    storeName: info.storeName,
    branchName: info.branchName,
    branchAddress: info.branchAddress,
    branchPhone: info.branchPhone,
    header: [t.kind === "DELIVERY" ? "DELIVERY ORDER" : "IN-STORE ORDER", t.customerName, t.customerPhone, t.address, t.note && `Note: ${t.note}`].filter(Boolean).join(" - "),
    footer: "Order slip - not a bill. Please pay at the counter.",
    receiptNo: `ORDER ${ticketNo(t.number)}`,
    dateTime: new Date(t.createdAt).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }),
    cashier: t.createdBy,
    items: t.lines.map((l) => ({ name: l.name, qty: formatQty(l.quantity), unit: l.unitLabel ?? "", rate: rs(l.price), amount: rs((Number(l.price) * Number(l.quantity)).toFixed(2)) })),
    subtotal: rs(t.estimatedTotal),
    total: rs(t.estimatedTotal),
    payments: [],
    change: null,
  };
}

/** Cashier: orders sent by order takers, oldest first. */
export function TicketsDialog({ tickets, onOpen, onCancel, onClose }: { tickets: TicketView[]; onOpen: (t: TicketView) => void; onCancel: (t: TicketView) => void; onClose: () => void }) {
  return (
    <Dialog title={`Waiting orders (${tickets.length})`} onClose={onClose} wide>
      {tickets.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">No orders waiting. Orders sent by order takers appear here.</p>
      ) : (
        <ul className="space-y-3" data-testid="ticket-list">
          {tickets.map((t) => (
            <li key={t.id} className="rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <span className="rounded-lg bg-navy-900 px-2 py-1 font-mono text-sm font-bold text-white">{ticketNo(t.number)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${t.kind === "DELIVERY" ? "bg-sky-100 text-sky-900" : "bg-emerald-100 text-emerald-900"}`}>{t.kind === "DELIVERY" ? "Delivery" : "In-store"}</span>
                </span>
                <span className="text-lg font-extrabold tabular-nums">{formatRs(t.estimatedTotal)}</span>
              </div>
              <p className="mt-1 text-xs text-muted">
                {t.createdBy} · {time(t.createdAt)} · {t.itemCount} item(s)
              </p>
              {(t.customerName || t.customerPhone) && (
                <p className="mt-1 text-sm font-semibold text-ink">
                  {t.customerName} {t.customerPhone && <span className="font-normal text-muted">· {t.customerPhone}</span>}
                </p>
              )}
              {t.address && <p className="text-sm text-muted">{t.address}</p>}
              <p className="mt-1 line-clamp-2 text-sm text-ink">{t.lines.map((l) => `${l.name} ${formatQty(l.quantity)}${l.unitLabel ? ` ${l.unitLabel}` : ""}`).join(" · ")}</p>
              {t.note && <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">Note: {t.note}</p>}
              <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
                <button type="button" onClick={() => onOpen(t)} className="h-12 rounded-xl bg-brand-red text-base font-bold text-white">
                  Open &amp; bill {ticketNo(t.number)}
                </button>
                <button type="button" onClick={() => confirm(`Cancel order ${ticketNo(t.number)}?`) && onCancel(t)} className="h-12 rounded-xl border border-line px-4 text-sm font-semibold text-brand-red">
                  Cancel
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

/** Order taker: who the order is for, then send it to the cashier. */
export function SendDialog({
  kind,
  total,
  count,
  onClose,
  onSend,
}: {
  kind: "IN_STORE" | "DELIVERY";
  total: string;
  count: number;
  onClose: () => void;
  onSend: (c: { kind: "IN_STORE" | "DELIVERY"; customerName: string; customerPhone: string; address: string; note: string }) => Promise<{ error?: string; fieldErrors?: Record<string, string> } | null>;
}) {
  const [k, setK] = useState(kind);
  const [c, setC] = useState({ customerName: "", customerPhone: "", address: "", note: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const f = "mt-1 block h-12 w-full rounded-xl border border-line px-3 text-base outline-none focus:border-navy-700 aria-[invalid=true]:border-brand-red";
  const set = (key: keyof typeof c) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setC({ ...c, [key]: e.target.value });
  return (
    <Dialog title="Send order to cashier" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          const r = await onSend({ kind: k, ...c });
          setBusy(false);
          if (r) {
            setError(r.error ?? "");
            setErrors(r.fieldErrors ?? {});
          }
        }}
        className="space-y-3"
      >
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Order type">
          {(["IN_STORE", "DELIVERY"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={k === v}
              onClick={() => setK(v)}
              className={`flex h-16 flex-col items-center justify-center rounded-xl border-2 text-base font-bold ${k === v ? (v === "DELIVERY" ? "border-sky-600 bg-sky-50 text-sky-900" : "border-emerald-600 bg-emerald-50 text-emerald-900") : "border-line bg-white text-navy-900"}`}
            >
              <span aria-hidden className="text-xl">{v === "DELIVERY" ? "🛵" : "🏪"}</span>
              {v === "DELIVERY" ? "Delivery" : "In-store"}
            </button>
          ))}
        </div>
        <label className="block text-sm font-semibold">
          Customer name <span className="font-normal text-muted">(optional)</span>
          <input value={c.customerName} onChange={set("customerName")} aria-invalid={!!errors.customerName} className={f} autoComplete="off" />
          {errors.customerName && <span className="text-xs text-brand-red">{errors.customerName}</span>}
        </label>
        <label className="block text-sm font-semibold">
          Phone{k === "IN_STORE" && <span className="font-normal text-muted"> (optional)</span>}
          <input value={c.customerPhone} onChange={set("customerPhone")} inputMode="tel" aria-invalid={!!errors.customerPhone} className={f} autoComplete="off" />
          {errors.customerPhone && <span className="text-xs text-brand-red">{errors.customerPhone}</span>}
        </label>
        {k === "DELIVERY" && (
          <label className="block text-sm font-semibold">
            Delivery address <span className="font-normal text-muted">(optional)</span>
            <textarea value={c.address} onChange={set("address")} rows={2} aria-invalid={!!errors.address} className={`${f} h-auto py-2`} />
            {errors.address && <span className="text-xs text-brand-red">{errors.address}</span>}
          </label>
        )}
        <label className="block text-sm font-semibold">
          Note <span className="font-normal text-muted">(optional, e.g. cut in small pieces)</span>
          <input value={c.note} onChange={set("note")} className={f} autoComplete="off" />
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className="flex h-14 w-full items-center justify-between rounded-xl bg-brand-red px-4 text-lg font-extrabold text-white disabled:opacity-60">
          <span>{busy ? "Sending…" : "Send to cashier"}</span>
          <span className="text-base tabular-nums">
            {count} item(s) · {formatRs(total)}
          </span>
        </button>
      </form>
    </Dialog>
  );
}

/** After sending: big order number, print the order slip, start the next order. */
export function SentScreen({ ticket, info, onNew }: { ticket: TicketView; info: PrintInfo; onNew: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Enter" && onNew();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNew]);
  const r = ticketReceipt(ticket, info);
  return (
    <div className="grid flex-1 place-items-center overflow-y-auto p-6">
      <div role="status" className="w-full max-w-sm rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-[var(--shadow-card)]">
        <span aria-hidden className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-600 text-2xl text-white">✓</span>
        <p className="mt-3 text-lg font-bold text-navy-900">Order sent to the cashier</p>
        <p className="mt-2 font-mono text-5xl font-extrabold text-navy-900" data-testid="ticket-number">
          {ticketNo(ticket.number)}
        </p>
        <p className="mt-1 text-sm text-muted">
          {ticket.kind === "DELIVERY" ? "Delivery" : "In-store"} · {ticket.itemCount} item(s) · about {formatRs(ticket.estimatedTotal)}
        </p>
        <PrintButtons className="mt-4" label="Print order slip" node={(mm) => <ReceiptPaper data={r} mm={mm} />} bytes={(w, cut) => escpos(receiptLines(r, w), { cut })} />
        <button type="button" autoFocus onClick={onNew} className="mt-4 h-14 w-full rounded-xl bg-navy-900 text-lg font-bold text-white">
          New order (Enter)
        </button>
        <a href="/orders" className="mt-3 block text-sm font-semibold text-navy-900 underline">
          My orders
        </a>
      </div>
    </div>
  );
}
