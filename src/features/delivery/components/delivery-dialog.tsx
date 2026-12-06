"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { createDeliveryAction, slipPrintedAction } from "@/features/delivery/actions";
import { customerSchema, mapsLink, METHOD_LABEL, SERVICE_LABEL, SERVICES, serviceName } from "@/features/delivery/schema";
import { escpos, receiptLines, slipLines, type ReceiptData, type SlipData } from "@/features/printing/receipt-text";
import { ReceiptPaper, SlipPaper } from "@/features/printing/papers";
import { PrintButtons } from "@/features/printing/smart-print";
import { formatRs } from "@/lib/calculations/money";
import { collectAmount, FARE_RE, PAY_MODE, QUICK_PAY, quickPayOf, type PayMode } from "@/features/delivery/fare";
import { riderText } from "@/features/delivery/rider-text";
import type { PrintInfo } from "@/features/billing/components/till";

type Request = {
  idempotencyKey: string;
  lines: { productId: string; variantId: string | null; quantity: string; openPrice: string | null }[];
  discount: { type: "AMOUNT" | "PERCENT"; value: string } | null;
  expectedTotal: string;
  ticketId?: string;
};
export type DeliveryDoneData = { id: string; orderNo: string; total: string; slip: SlipData; riderText: string; duplicate?: boolean; receipt?: ReceiptData; offline?: boolean };
export type DeliveryCustomer = ReturnType<typeof toCustomer>;

const field = "mt-1 block h-11 w-full rounded-lg border border-line px-3 text-base outline-none focus:border-navy-700 focus:ring-2 focus:ring-navy-700/15 aria-[invalid=true]:border-brand-red";
const label = "block text-sm font-semibold text-ink";

function FieldError({ id, msg }: { id: string; msg?: string }) {
  return msg ? (
    <span id={id} className="mt-1 block text-xs font-semibold text-brand-red">
      {msg}
    </span>
  ) : null;
}

type Form = {
  customerName: string;
  customerPhone: string;
  receiverPhone: string;
  address: string;
  locationUrl: string;
  service: (typeof SERVICES)[number];
  serviceOther: string;
  riderName: string;
  riderPhone: string;
  riderVehicle: string;
  pickupAddress: string;
  pickupLocationUrl: string;
  payMode: PayMode | null;
  deliveryFare: string;
  note: string;
};

/** Form → what the server stores (method + status come from the chosen payment mode). */
function toCustomer({ payMode, ...c }: Form) {
  const m = PAY_MODE[payMode ?? "COD"];
  return { ...c, deliveryFare: c.deliveryFare.trim() || "0", paymentMethod: m.method, paymentStatus: m.status };
}

/** One text input with its label and error (error outside the label so it is not part of the name). */
function Field({
  k,
  label: text,
  hint,
  value,
  error,
  onChange,
  textarea,
  link,
  ...rest
}: {
  k: string;
  label: string;
  hint?: string;
  value: string;
  error?: string;
  onChange: (v: string) => void;
  textarea?: boolean;
  link?: boolean;
} & Pick<React.InputHTMLAttributes<HTMLInputElement>, "inputMode" | "placeholder" | "autoFocus" | "type" | "autoComplete" | "className">) {
  const common = {
    value,
    "aria-invalid": !!error,
    "aria-describedby": error ? `err-${k}` : undefined,
  };
  return (
    <div className={rest.className}>
      <label className={label}>
        {text} {hint && <span className="font-normal text-muted">({hint})</span>}
        {textarea ? (
          <textarea className={`${field} h-auto py-2`} rows={2} placeholder={rest.placeholder} onChange={(e) => onChange(e.target.value)} {...common} />
        ) : (
          <div className="flex gap-2">
            <input
              className={field}
              inputMode={rest.inputMode}
              placeholder={rest.placeholder}
              autoFocus={rest.autoFocus}
              type={rest.type}
              autoComplete={rest.autoComplete ?? "off"}
              onChange={(e) => onChange(link ? e.target.value.trim() : e.target.value)}
              {...common}
            />
            {link && /^https?:\/\//.test(value) && (
              <a href={value} target="_blank" rel="noopener noreferrer" className="mt-1 grid h-11 shrink-0 place-items-center rounded-lg border border-line px-3 text-sm font-semibold">
                Open
              </a>
            )}
          </div>
        )}
      </label>
      <FieldError id={`err-${k}`} msg={error} />
    </div>
  );
}

/**
 * "Deliver order" from the billing screen: the bill's items are already chosen.
 * One short form — phone, delivery service, fare and how the customer paid — then one button:
 * "Save & Print Order" saves the order (once: same key on every retry), deducts stock and prints the rider slip.
 * Name, address, map link and rider details are optional. The shop pickup location comes from Admin Settings.
 */
export function DeliveryDialog({
  total,
  online,
  lines,
  request,
  printInfo,
  onClose,
  onSaved,
  onPricesChanged,
  saveOffline,
  prefill,
}: {
  /** Keeps the order on this device (no internet); returns the short reference printed as PENDING. */
  saveOffline?: (customer: DeliveryCustomer) => Promise<string>;
  prefill?: { customerName?: string | null; customerPhone?: string | null; address?: string | null; note?: string | null };
  total: string;
  online: boolean;
  lines: { name: string; qty: string; unit: string; amount: string }[];
  request: Request;
  printInfo: PrintInfo;
  onClose: () => void;
  onSaved: (d: DeliveryDoneData) => void;
  onPricesChanged: () => void;
}) {
  const pickupAddress = printInfo.pickupAddress ?? [printInfo.branchName, printInfo.branchAddress].filter(Boolean).join(", ");
  const [c, setC] = useState<Form>({
    customerName: prefill?.customerName ?? "",
    customerPhone: prefill?.customerPhone ?? "",
    receiverPhone: "",
    address: prefill?.address ?? "",
    locationUrl: "",
    service: "BYKEA",
    serviceOther: "",
    riderName: "",
    riderPhone: "",
    riderVehicle: "",
    pickupAddress,
    pickupLocationUrl: printInfo.pickupLocationUrl ?? "",
    payMode: null,
    deliveryFare: "",
    note: prefill?.note ?? "",
  });
  const [more, setMore] = useState(false);
  const fare = c.deliveryFare.trim() || "0";
  const fareOk = FARE_RE.test(fare);
  const cod = c.payMode === "COD";
  const collect = collectAmount(cod, total, fareOk ? fare : "0");
  const quick = c.payMode ? quickPayOf(c.payMode) : null;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const set = (k: keyof Form, v: string) => {
    setC((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };
  const err = (k: string) => errors[k] || undefined;
  const hidden = ["riderName", "riderPhone", "riderVehicle", "receiverPhone", "note"];

  const save = () => {
    setError("");
    const r = customerSchema.safeParse(toCustomer(c));
    if (!c.payMode || !r.success) {
      const fe: Record<string, string> = {};
      if (!r.success) for (const i of r.error.issues) if (i.path[0]) fe[String(i.path[0])] ??= i.message;
      if (!c.payMode) fe.payMode = "Choose how the customer paid (or COD)";
      setErrors(fe);
      if (Object.keys(fe).some((k) => hidden.includes(k))) setMore(true);
      setError("Please check the highlighted fields.");
      return;
    }
    const payMode = c.payMode;
    start(async () => {
      const keepOffline = async () => {
        if (!saveOffline) return false;
        try {
          const ref = await saveOffline(toCustomer(c));
          const f = fareOk ? fare : "0";
          finish({ id: "", orderNo: `PENDING ${ref}`, grandTotal: total, deliveryFare: f, collectAmount: collectAmount(cod, total, f).toFixed(2), offline: true });
          return true;
        } catch {
          return false;
        }
      };
      if (!online && (await keepOffline())) return;
      let res;
      try {
        res = await createDeliveryAction({ ...request, customer: toCustomer(c) });
      } catch {
        // No answer: keep it on this device (same key, so it is never saved twice if it did reach the server).
        if (await keepOffline()) return;
        setError("Not saved — no answer from the server. Check the internet and press Save & Print again (it will not be saved twice).");
        return;
      }
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        if (res.fieldErrors && Object.keys(res.fieldErrors).some((k) => hidden.includes(k))) setMore(true);
        setError(res.error);
        if (res.pricesChanged) onPricesChanged();
        return;
      }
      finish(res.order);
    });
    function finish(order: { id: string; orderNo: string; grandTotal: string; deliveryFare: string; collectAmount: string; duplicate?: boolean; offline?: boolean }) {
      const res = { order };
      const vehicle = c.riderVehicle.trim().toUpperCase();
      const slip: SlipData = {
        storeName: printInfo.storeName,
        branchName: printInfo.branchName,
        branchAddress: null,
        branchPhone: printInfo.branchPhone,
        orderNo: res.order.orderNo,
        dateTime: new Date().toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }),
        service: serviceName(c.service, c.serviceOther),
        riderName: c.riderName.trim() || null,
        riderPhone: c.riderPhone.trim() || null,
        riderVehicle: vehicle || null,
        pickupAddress: c.pickupAddress.trim() || null,
        pickupLocationUrl: c.pickupLocationUrl || null,
        customerName: c.customerName.trim(),
        customerPhone: c.customerPhone.trim(),
        receiverPhone: c.receiverPhone || null,
        address: c.address.trim(),
        locationUrl: c.locationUrl || null,
        items: lines,
        total: formatRs(res.order.grandTotal, { symbol: false }),
        paymentStatus: PAY_MODE[payMode].status,
        paymentMethod: cod ? "Cash on Delivery" : METHOD_LABEL[PAY_MODE[payMode].method],
        cod,
        deliveryFare: formatRs(res.order.deliveryFare, { symbol: false }),
        collect: formatRs(res.order.collectAmount, { symbol: false }),
        note: c.note || null,
      };
      onSaved({
        id: res.order.id,
        orderNo: res.order.orderNo,
        total: res.order.grandTotal,
        duplicate: res.order.duplicate,
        slip,
        riderText: riderText({ ...c, riderVehicle: vehicle, orderNo: res.order.orderNo, storeName: printInfo.storeName, branchName: printInfo.branchName, total: slip.total, paymentStatus: slip.paymentStatus, paymentMethodLabel: slip.paymentMethod, cod, fare: slip.deliveryFare, collect: slip.collect }),
        offline: order.offline,
      });
    }
  };

  const legend = "text-xs font-bold tracking-wider text-muted uppercase";
  const choice = "rounded-lg border border-line text-sm font-semibold aria-checked:border-navy-900 aria-checked:bg-navy-900 aria-checked:text-white";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/50 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !pending && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Delivery details" className="max-h-[94dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-2xl sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-navy-900">Delivery order · {formatRs(total)}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-full hover:bg-navy-100">
            ✕
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!pending) save();
          }}
          className="space-y-4"
          noValidate
        >
          <fieldset className="space-y-3">
            <legend className={legend}>Customer</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field k="customerPhone" label="Customer phone" autoFocus inputMode="tel" placeholder="0300 1234567" value={c.customerPhone} error={err("customerPhone")} onChange={(v) => set("customerPhone", v)} />
              <Field k="customerName" label="Customer name" hint="optional" value={c.customerName} error={err("customerName")} onChange={(v) => set("customerName", v)} />
            </div>
            <Field k="address" label="Address" hint="optional" textarea placeholder="House, street, area, landmark" value={c.address} error={err("address")} onChange={(v) => set("address", v)} />
            <Field k="locationUrl" label="Google Maps link" hint="optional" link type="url" inputMode="url" placeholder="https://maps.app.goo.gl/…" value={c.locationUrl} error={err("locationUrl")} onChange={(v) => set("locationUrl", v)} />
          </fieldset>

          <fieldset className="space-y-3 border-t border-line pt-3">
            <legend className={legend}>Delivery</legend>
            <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Delivery service">
              {SERVICES.map((sv) => (
                <button key={sv} type="button" role="radio" aria-checked={c.service === sv} onClick={() => set("service", sv)} className={`h-11 ${choice}`}>
                  {SERVICE_LABEL[sv]}
                </button>
              ))}
            </div>
            {c.service === "OTHER" && <Field k="serviceOther" label="Service name" value={c.serviceOther} error={err("serviceOther")} onChange={(v) => set("serviceOther", v)} />}
            <Field k="deliveryFare" label="Delivery fare (Rs)" hint="if any — paid by the customer to the rider" inputMode="decimal" placeholder="0" value={c.deliveryFare} error={err("deliveryFare")} onChange={(v) => set("deliveryFare", v.replace(/[^0-9.]/g, ""))} />
          </fieldset>

          <fieldset className="space-y-3 border-t border-line pt-3">
            <legend className={legend}>Payment</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Payment" aria-invalid={!!err("payMode")} aria-describedby={err("payMode") ? "err-payMode" : undefined}>
              {QUICK_PAY.map((q) => (
                <button
                  key={q.key}
                  type="button"
                  role="radio"
                  aria-checked={quick === q.key}
                  onClick={() => {
                    // Keep the chosen wallet when tapping the wallet button again.
                    set("payMode", quick === q.key && c.payMode ? c.payMode : q.modes[0]);
                  }}
                  className={`min-h-12 px-2 py-1 leading-tight ${choice} ${q.key === "COD" ? "aria-checked:!border-amber-600 aria-checked:!bg-amber-600" : ""}`}
                >
                  {q.label}
                </button>
              ))}
            </div>
            <FieldError id="err-payMode" msg={err("payMode")} />
            {quick === "WALLET" && (
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Wallet">
                {(["EASYPAISA", "JAZZCASH"] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={c.payMode === m} onClick={() => set("payMode", m)} className={`h-10 ${choice}`}>
                    {METHOD_LABEL[m]}
                  </button>
                ))}
              </div>
            )}
            <dl aria-label="Amount to collect" className="rounded-lg border border-line bg-offwhite px-3 py-2 text-sm">
              <div className="flex justify-between py-0.5">
                <dt>Product total</dt>
                <dd className="tabular-nums">{formatRs(total)}</dd>
              </div>
              <div className="flex justify-between py-0.5">
                <dt>Delivery fare</dt>
                <dd className="tabular-nums">{fareOk ? formatRs(fare) : "—"}</dd>
              </div>
              <div className="flex justify-between py-0.5">
                <dt>Payment</dt>
                <dd className="font-semibold" data-testid="pay-status">
                  {!c.payMode ? <span className="text-muted">Choose above</span> : cod ? <span className="text-amber-700">COD — unpaid</span> : <span className="text-emerald-700">Paid — {METHOD_LABEL[PAY_MODE[c.payMode].method]}</span>}
                </dd>
              </div>
              <div className="mt-1 flex justify-between border-t border-line pt-1.5 text-base font-extrabold text-navy-900">
                <dt>{!c.payMode ? "Rider collects" : cod ? "Rider collects (order + fare)" : "Rider collects (fare only)"}</dt>
                <dd className="tabular-nums" data-testid="collect-amount">{c.payMode ? formatRs(collect) : "—"}</dd>
              </div>
            </dl>
          </fieldset>

          <p className="text-xs text-muted">
            <span className="font-semibold text-ink">Pickup:</span> {pickupAddress || "—"}
            {c.pickupLocationUrl ? " · map link on slip" : " · tip: an admin can save the shop map link in Settings"}
          </p>

          <details open={more} onToggle={(e) => setMore((e.target as HTMLDetailsElement).open)} className="rounded-lg border border-line">
            <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-navy-900">Rider &amp; extra details (optional)</summary>
            <div className="space-y-3 border-t border-line p-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field k="riderName" label="Rider name" value={c.riderName} error={err("riderName")} onChange={(v) => set("riderName", v)} />
                <Field k="riderPhone" label="Rider phone" inputMode="tel" value={c.riderPhone} error={err("riderPhone")} onChange={(v) => set("riderPhone", v)} />
                <Field k="riderVehicle" label="Bike no." placeholder="LEA-1234" value={c.riderVehicle} error={err("riderVehicle")} onChange={(v) => set("riderVehicle", v.toUpperCase())} />
              </div>
              <Field k="receiverPhone" label="Receiver phone" hint="if someone else receives" inputMode="tel" value={c.receiverPhone} error={err("receiverPhone")} onChange={(v) => set("receiverPhone", v)} />
              <Field k="note" label="Note" hint="printed on the slip" value={c.note} error={err("note")} onChange={(v) => set("note", v)} />
            </div>
          </details>

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
              {error}
            </p>
          )}
          {!online && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="offline-delivery-note">
              {saveOffline ? "No internet — the order is saved on this device, the slip prints as PENDING, and it is sent automatically when the internet is back." : "Delivery orders need internet. Connect and try again."}
            </p>
          )}
          <button type="submit" disabled={pending || (!online && !saveOffline)} className="h-14 w-full rounded-xl bg-brand-red text-lg font-extrabold text-white shadow-md shadow-brand-red/20 disabled:opacity-40">
            {pending ? "Saving…" : "Save & Print Order"}
          </button>
        </form>
      </div>
    </div>
  );
}

export function DeliveryDone({ data, onNew }: { data: DeliveryDoneData; onNew: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Enter" && !(e.target as HTMLElement).closest("button,a") && onNew();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNew]);
  return (
    <div className="grid flex-1 place-items-center overflow-y-auto p-6">
      <div role="status" className="w-full max-w-sm rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-[var(--shadow-card)]">
        <span aria-hidden className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-600 text-2xl text-white">
          ✓
        </span>
        <p className="mt-3 text-lg font-bold text-navy-900">{data.offline ? "Saved on this device · slip sent to print" : data.duplicate ? "Order already saved" : "Order saved · slip sent to print"}</p>
        {data.offline && (
          <p className="mt-1 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900" data-testid="pending-sync">
            Pending sync — it gets its order number when the internet is back. Do not enter it again.
          </p>
        )}
        <p className="font-mono text-sm text-muted">{data.orderNo}</p>
        <p className="mt-3 text-3xl font-extrabold tabular-nums">{formatRs(data.total)}</p>
        <p className="mt-1 text-sm font-semibold">
          {data.slip.service}
          {data.slip.riderVehicle ? ` · Bike ${data.slip.riderVehicle}` : ""} · {data.slip.cod ? "COD — unpaid" : `Paid (${data.slip.paymentMethod})`}
        </p>
        <p className="mt-1 text-sm">
          Rider collects <strong className="tabular-nums" data-testid="done-collect">Rs {data.slip.collect}</strong>
          {!data.slip.cod && " (delivery fare only)"}
        </p>
        <PrintButtons
          className="mt-4"
          label="Reprint slip"
          autoPrint={!data.duplicate}
          node={(mm) => <SlipPaper data={data.slip} mm={mm} />}
          bytes={(w, cut) => escpos(slipLines(data.slip, w), { cut })}
          onPrinted={() => data.id && void slipPrintedAction(data.id)}
        />
        <p className="mt-1 text-xs text-muted">Reprint gives another copy only — no new order, no stock change.</p>
        {data.receipt && (
          <PrintButtons
            className="mt-2"
            label="Print customer bill"
            node={(mm) => <ReceiptPaper data={data.receipt!} mm={mm} />}
            bytes={(w, cut) => escpos(receiptLines(data.receipt!, w), { cut })}
          />
        )}
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(data.riderText);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
          className="mt-2 h-11 w-full rounded-xl border border-line font-semibold text-navy-900 hover:bg-navy-100"
        >
          {copied ? "Copied — paste it in the rider app / WhatsApp" : "Copy details for rider"}
        </button>
        {data.id && (
          <Link href={`/deliveries/${data.id}`} className="mt-3 block text-sm font-semibold text-navy-900 underline">
            View order
          </Link>
        )}
        <button type="button" onClick={onNew} className="mt-4 h-14 w-full rounded-xl bg-navy-900 text-lg font-bold text-white">
          New bill (Enter)
        </button>
      </div>
    </div>
  );
}

/** "Use my current location" → Google Maps link (needs location permission and HTTPS). */
export function currentLocationLink() {
  return new Promise<string>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Location is not available on this device."));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(mapsLink(p.coords.latitude, p.coords.longitude)),
      (e) => reject(new Error(e.code === 1 ? "Location permission was refused." : "Could not get the location.")),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  });
}
