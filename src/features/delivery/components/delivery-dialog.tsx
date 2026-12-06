"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { createDeliveryAction, slipPrintedAction } from "@/features/delivery/actions";
import { customerSchema, mapsLink, METHOD_LABEL, SERVICE_LABEL, SERVICES, serviceName } from "@/features/delivery/schema";
import { escpos, receiptLines, slipLines, type ReceiptData, type SlipData } from "@/features/printing/receipt-text";
import { ReceiptPaper, SlipPaper } from "@/features/printing/papers";
import { PrintButtons } from "@/features/printing/smart-print";
import { d, formatRs } from "@/lib/calculations/money";
import { collectAmount, FARE_RE, PAY_MODE, PAY_MODES, type PayMode } from "@/features/delivery/fare";
import { riderText } from "@/features/delivery/rider-text";
import type { PrintInfo } from "@/features/billing/components/till";

type Request = {
  idempotencyKey: string;
  lines: { productId: string; variantId: string | null; quantity: string; openPrice: string | null }[];
  discount: { type: "AMOUNT" | "PERCENT"; value: string } | null;
  expectedTotal: string;
  ticketId?: string;
};
export type DeliveryDoneData = { id: string; orderNo: string; total: string; slip: SlipData; riderText: string; duplicate?: boolean; receipt?: ReceiptData };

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
  payMode: PayMode;
  deliveryFare: string;
  note: string;
};

/** Form → what the server stores (method + status come from the chosen payment mode). */
function toCustomer({ payMode, ...c }: Form) {
  const m = PAY_MODE[payMode];
  return { ...c, deliveryFare: c.deliveryFare.trim(), paymentMethod: m.method, paymentStatus: m.status };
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

function ReviewRow({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-2 py-1.5 text-sm">
      <dt className="text-muted">{k}</dt>
      <dd className="min-w-0 font-semibold break-words text-ink">{children}</dd>
    </div>
  );
}

/**
 * "Deliver order" from the billing screen: the bill's items are already chosen.
 * Step 1 — customer, rider (incl. bike number), pickup and payment details.
 * Step 2 — review everything, then confirm: the order is saved and the rider slip prints.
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
  prefill,
}: {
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
    pickupAddress: [printInfo.branchName, printInfo.branchAddress].filter(Boolean).join(", "),
    pickupLocationUrl: printInfo.pickupLocationUrl ?? "",
    payMode: "COD",
    deliveryFare: "",
    note: prefill?.note ?? "",
  });
  const fareOk = FARE_RE.test(c.deliveryFare.trim());
  const cod = c.payMode === "COD";
  const collect = collectAmount(cod, total, fareOk ? c.deliveryFare.trim() : "0");
  const [step, setStep] = useState<"form" | "review">("form");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const set = (k: keyof Form, v: string) => {
    setC((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };
  const err = (k: string) => errors[k] || undefined;

  const review = () => {
    setError("");
    const r = customerSchema.safeParse(toCustomer(c));
    if (!r.success || !c.deliveryFare.trim()) {
      const fe: Record<string, string> = {};
      if (!r.success) for (const i of r.error.issues) if (i.path[0]) fe[String(i.path[0])] ??= i.message;
      if (!c.deliveryFare.trim()) fe.deliveryFare = "Enter the delivery fare in rupees (0 if there is none)";
      setErrors(fe);
      setError("Please check the highlighted fields.");
      return;
    }
    setStep("review");
  };

  const save = () =>
    start(async () => {
      setError("");
      let res;
      try {
        res = await createDeliveryAction({ ...request, customer: toCustomer(c) });
      } catch {
        setError("Not saved — no answer from the server. Check the internet and press Confirm again (it will not be saved twice).");
        return;
      }
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setError(res.error);
        if (res.fieldErrors && Object.keys(res.fieldErrors).length) setStep("form");
        if (res.pricesChanged) onPricesChanged();
        return;
      }
      const vehicle = c.riderVehicle.trim().toUpperCase();
      const slip: SlipData = {
        storeName: printInfo.storeName,
        branchName: printInfo.branchName,
        branchAddress: printInfo.branchAddress,
        branchPhone: printInfo.branchPhone,
        orderNo: res.order.orderNo,
        dateTime: new Date().toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }),
        service: serviceName(c.service, c.serviceOther),
        riderName: c.riderName.trim() || null,
        riderPhone: c.riderPhone.trim() || null,
        riderVehicle: vehicle || null,
        pickupAddress: c.pickupAddress.trim() || null,
        pickupLocationUrl: c.pickupLocationUrl || null,
        customerName: c.customerName,
        customerPhone: c.customerPhone,
        receiverPhone: c.receiverPhone || null,
        address: c.address,
        locationUrl: c.locationUrl || null,
        items: lines,
        total: formatRs(res.order.grandTotal, { symbol: false }),
        paymentStatus: PAY_MODE[c.payMode].status,
        paymentMethod: cod ? "Cash on Delivery" : METHOD_LABEL[PAY_MODE[c.payMode].method],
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
      });
    });

  const legend = "text-xs font-bold tracking-wider text-muted uppercase";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/50 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !pending && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Delivery details" className="max-h-[94dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-bold text-navy-900">Deliver order · {formatRs(total)}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-full hover:bg-navy-100">
            ✕
          </button>
        </div>
        <ol className="mb-4 flex gap-2 text-xs font-semibold" aria-label="Steps">
          <li className={`rounded-full px-2.5 py-1 ${step === "form" ? "bg-navy-900 text-white" : "bg-navy-100 text-navy-900"}`} aria-current={step === "form" ? "step" : undefined}>1. Details</li>
          <li className={`rounded-full px-2.5 py-1 ${step === "review" ? "bg-navy-900 text-white" : "bg-navy-100 text-navy-900"}`} aria-current={step === "review" ? "step" : undefined}>2. Review &amp; print slip</li>
        </ol>

        {step === "form" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              review();
            }}
            className="space-y-4"
            noValidate
          >
            <fieldset className="space-y-3">
              <legend className={legend}>Customer</legend>
              <Field k="customerName" label="Customer name" autoFocus value={c.customerName} error={err("customerName")} onChange={(v) => set("customerName", v)} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field k="customerPhone" label="Customer phone" inputMode="tel" placeholder="0300 1234567" value={c.customerPhone} error={err("customerPhone")} onChange={(v) => set("customerPhone", v)} />
                <Field k="receiverPhone" label="Receiver phone" hint="if different" inputMode="tel" value={c.receiverPhone} error={err("receiverPhone")} onChange={(v) => set("receiverPhone", v)} />
              </div>
              <Field k="address" label="Delivery address" textarea placeholder="House, street, area, landmark" value={c.address} error={err("address")} onChange={(v) => set("address", v)} />
              <Field k="locationUrl" label="Google Maps location link" hint="customer's shared location" link type="url" inputMode="url" placeholder="https://maps.app.goo.gl/…" value={c.locationUrl} error={err("locationUrl")} onChange={(v) => set("locationUrl", v)} />
            </fieldset>

            <fieldset className="space-y-3 border-t border-line pt-3">
              <legend className={legend}>Rider</legend>
              <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Delivery service">
                {SERVICES.map((sv) => (
                  <button
                    key={sv}
                    type="button"
                    role="radio"
                    aria-checked={c.service === sv}
                    onClick={() => set("service", sv)}
                    className="h-11 rounded-lg border border-line text-sm font-semibold aria-checked:border-navy-900 aria-checked:bg-navy-900 aria-checked:text-white"
                  >
                    {SERVICE_LABEL[sv]}
                  </button>
                ))}
              </div>
              {c.service === "OTHER" && <Field k="serviceOther" label="Service name" value={c.serviceOther} error={err("serviceOther")} onChange={(v) => set("serviceOther", v)} />}
              <div className="grid gap-3 sm:grid-cols-3">
                <Field k="riderName" label="Rider name" hint="if known" value={c.riderName} error={err("riderName")} onChange={(v) => set("riderName", v)} />
                <Field k="riderPhone" label="Rider phone" inputMode="tel" value={c.riderPhone} error={err("riderPhone")} onChange={(v) => set("riderPhone", v)} />
                <Field k="riderVehicle" label="Bike / vehicle no." placeholder="LEA-1234" value={c.riderVehicle} error={err("riderVehicle")} onChange={(v) => set("riderVehicle", v.toUpperCase())} />
              </div>
            </fieldset>

            <fieldset className="space-y-3 border-t border-line pt-3">
              <legend className={legend}>Shop pickup</legend>
              <Field k="pickupAddress" label="Pickup location" value={c.pickupAddress} error={err("pickupAddress")} onChange={(v) => set("pickupAddress", v)} />
              <Field k="pickupLocationUrl" label="Pickup Google Maps link" link type="url" inputMode="url" placeholder="https://maps.app.goo.gl/…" value={c.pickupLocationUrl} error={err("pickupLocationUrl")} onChange={(v) => set("pickupLocationUrl", v)} />
              {!printInfo.pickupLocationUrl && <p className="text-xs text-muted">Tip: a manager can save the shop link once under Branch, then it fills in automatically.</p>}
            </fieldset>

            <fieldset className="space-y-3 border-t border-line pt-3">
              <legend className={legend}>Payment</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="How is the customer paying?">
                {PAY_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={c.payMode === m}
                    onClick={() => set("payMode", m)}
                    className="flex min-h-12 flex-col items-center justify-center rounded-lg border border-line px-1 py-1 text-sm font-semibold aria-checked:border-navy-900 aria-checked:bg-navy-900 aria-checked:text-white"
                  >
                    <span>{PAY_MODE[m].label}</span>
                    <span className="text-[11px] font-normal opacity-80">{PAY_MODE[m].hint}</span>
                  </button>
                ))}
              </div>
              <Field k="deliveryFare" label="Delivery fare (Rs)" hint="rider's fare, paid by the customer" inputMode="decimal" placeholder="e.g. 200" value={c.deliveryFare} error={err("deliveryFare")} onChange={(v) => set("deliveryFare", v.replace(/[^0-9.]/g, ""))} />
              <dl aria-label="Amount to collect" className="rounded-lg border border-line bg-offwhite px-3 py-2 text-sm">
                <div className="flex justify-between py-0.5">
                  <dt>Product amount{!cod && <span className="ms-1 font-semibold text-emerald-700">(already paid)</span>}</dt>
                  <dd className="tabular-nums">{formatRs(total)}</dd>
                </div>
                <div className="flex justify-between py-0.5">
                  <dt>Delivery fare</dt>
                  <dd className="tabular-nums">{fareOk ? formatRs(c.deliveryFare.trim()) : "—"}</dd>
                </div>
                <div className="mt-1 flex justify-between border-t border-line pt-1.5 text-base font-extrabold text-navy-900">
                  <dt>{cod ? "Total to collect" : "Rider collects (fare only)"}</dt>
                  <dd className="tabular-nums" data-testid="collect-amount">{formatRs(collect)}</dd>
                </div>
              </dl>
              <Field k="note" label="Note" hint="optional, printed on the slip" value={c.note} error={err("note")} onChange={(v) => set("note", v)} />
            </fieldset>

            {error && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
                {error}
              </p>
            )}
            <button type="submit" className="h-14 w-full rounded-xl bg-navy-900 text-lg font-extrabold text-white">
              Next: review →
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <section aria-label="Order">
              <h3 className={legend}>Order</h3>
              <dl className="divide-y divide-line">
                <ReviewRow k="Order no.">Given when you confirm (e.g. {printInfo.branchCode ? `${printInfo.branchCode}-D00001` : "LHR-D00001"})</ReviewRow>
              </dl>
              <ul className="mt-1 divide-y divide-line rounded-lg border border-line text-sm">
                {lines.map((l, i) => (
                  <li key={i} className="flex justify-between gap-2 px-3 py-1.5">
                    <span>
                      {l.qty}
                      {l.unit} {l.name}
                    </span>
                    <span className="font-semibold tabular-nums">{l.amount}</span>
                  </li>
                ))}
                <li className="flex justify-between gap-2 bg-offwhite px-3 py-2 font-bold">
                  <span>Total</span>
                  <span className="tabular-nums">{formatRs(total)}</span>
                </li>
              </ul>
            </section>
            <section aria-label="Customer">
              <h3 className={legend}>Customer</h3>
              <dl className="divide-y divide-line">
                <ReviewRow k="Name">{c.customerName}</ReviewRow>
                <ReviewRow k="Phone">{c.customerPhone}</ReviewRow>
                {c.receiverPhone && <ReviewRow k="Receiver">{c.receiverPhone}</ReviewRow>}
                <ReviewRow k="Address">{c.address}</ReviewRow>
                <ReviewRow k="Location">{c.locationUrl ? <a href={c.locationUrl} target="_blank" rel="noopener noreferrer" className="break-all underline">{c.locationUrl}</a> : <span className="text-amber-700">No map link</span>}</ReviewRow>
              </dl>
            </section>
            <section aria-label="Rider">
              <h3 className={legend}>Rider</h3>
              <dl className="divide-y divide-line">
                <ReviewRow k="Service">{serviceName(c.service, c.serviceOther)}</ReviewRow>
                <ReviewRow k="Rider">{[c.riderName, c.riderPhone].filter(Boolean).join(" · ") || <span className="text-muted">—</span>}</ReviewRow>
                <ReviewRow k="Bike no.">{c.riderVehicle || <span className="text-amber-700">Not entered</span>}</ReviewRow>
                <ReviewRow k="Pickup">
                  {c.pickupAddress || "—"}
                  {c.pickupLocationUrl && <span className="block font-normal break-all">{c.pickupLocationUrl}</span>}
                </ReviewRow>
              </dl>
            </section>
            <section aria-label="Payment">
              <h3 className={legend}>Payment</h3>
              <dl className="divide-y divide-line">
                <ReviewRow k="Method">{cod ? "Cash on Delivery" : PAY_MODE[c.payMode].label}</ReviewRow>
                <ReviewRow k="Status">{cod ? "Unpaid — rider collects" : "Paid"}</ReviewRow>
                <ReviewRow k="Product amount">
                  {formatRs(total)}
                  {!cod && <span className="ms-1 text-emerald-700">(already paid)</span>}
                </ReviewRow>
                <ReviewRow k="Delivery fare">{formatRs(d(c.deliveryFare || "0"))}</ReviewRow>
                <ReviewRow k={cod ? "Total to collect" : "Rider collects"}>
                  <span className="text-base font-extrabold">{formatRs(collect)}</span>
                  {!cod && <span className="ms-1 font-normal text-muted">(fare only)</span>}
                </ReviewRow>
                {c.note && <ReviewRow k="Note">{c.note}</ReviewRow>}
              </dl>
            </section>

            {error && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
                {error}
              </p>
            )}
            {!online && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Delivery orders need internet. Connect and try again.</p>}
            <div className="grid grid-cols-[auto_1fr] gap-2">
              <button type="button" disabled={pending} onClick={() => setStep("form")} className="h-14 rounded-xl border border-line px-4 font-semibold text-navy-900 hover:bg-navy-100 disabled:opacity-40">
                ← Edit
              </button>
              <button type="button" disabled={pending || !online} onClick={save} className="h-14 rounded-xl bg-brand-red text-lg font-extrabold text-white disabled:opacity-40">
                {pending ? "Saving…" : "Confirm & print slip"}
              </button>
            </div>
          </div>
        )}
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
        <p className="mt-3 text-lg font-bold text-navy-900">Delivery order saved</p>
        <p className="font-mono text-sm text-muted">{data.orderNo}</p>
        <p className="mt-3 text-3xl font-extrabold tabular-nums">{formatRs(data.total)}</p>
        <p className="mt-1 text-sm font-semibold">
          {data.slip.service}
          {data.slip.riderVehicle ? ` · Bike ${data.slip.riderVehicle}` : ""} · {data.slip.cod ? "Cash on delivery" : `Paid (${data.slip.paymentMethod})`}
        </p>
        <p className="mt-1 text-sm">
          Rider collects <strong className="tabular-nums">Rs {data.slip.collect}</strong>
          {!data.slip.cod && " (delivery fare only)"}
        </p>
        <PrintButtons
          className="mt-4"
          label="Print rider slip"
          autoPrint={!data.duplicate}
          node={(mm) => <SlipPaper data={data.slip} mm={mm} />}
          bytes={(w, cut) => escpos(slipLines(data.slip, w), { cut })}
          onPrinted={() => void slipPrintedAction(data.id)}
        />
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
        <Link href={`/deliveries/${data.id}`} className="mt-3 block text-sm font-semibold text-navy-900 underline">
          View order
        </Link>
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
