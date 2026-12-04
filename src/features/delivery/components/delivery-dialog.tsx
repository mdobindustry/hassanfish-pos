"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { createDeliveryAction } from "@/features/delivery/actions";
import { mapsLink, METHOD_LABEL, PAY_STATUS_LABEL, SERVICE_LABEL, SERVICES, serviceName } from "@/features/delivery/schema";
import { escpos, slipLines, type SlipData } from "@/features/printing/receipt-text";
import { SlipPaper } from "@/features/printing/papers";
import { PrintButtons } from "@/features/printing/smart-print";
import { formatRs } from "@/lib/calculations/money";
import { riderText } from "@/features/delivery/rider-text";
import type { PrintInfo } from "@/features/billing/components/till";

type Request = {
  idempotencyKey: string;
  lines: { productId: string; variantId: string | null; quantity: string; openPrice: string | null }[];
  discount: { type: "AMOUNT" | "PERCENT"; value: string } | null;
  expectedTotal: string;
};
export type DeliveryDoneData = { id: string; orderNo: string; total: string; slip: SlipData; riderText: string; duplicate?: boolean };

const field = "mt-1 block h-11 w-full rounded-lg border border-line px-3 text-base outline-none focus:border-navy-700 focus:ring-2 focus:ring-navy-700/15 aria-[invalid=true]:border-brand-red";
const label = "block text-sm font-semibold text-ink";

function FieldError({ id, msg }: { id: string; msg?: string }) {
  return msg ? (
    <span id={id} className="mt-1 block text-xs font-semibold text-brand-red">
      {msg}
    </span>
  ) : null;
}

export function DeliveryDialog({
  total,
  online,
  lines,
  request,
  printInfo,
  onClose,
  onSaved,
  onPricesChanged,
}: {
  total: string;
  online: boolean;
  lines: { name: string; qty: string; unit: string; amount: string }[];
  request: Request;
  printInfo: PrintInfo;
  onClose: () => void;
  onSaved: (d: DeliveryDoneData) => void;
  onPricesChanged: () => void;
}) {
  const [c, setC] = useState({
    customerName: "",
    customerPhone: "",
    receiverPhone: "",
    address: "",
    locationUrl: "",
    service: "BYKEA" as (typeof SERVICES)[number],
    serviceOther: "",
    riderName: "",
    riderPhone: "",
    paymentMethod: "CASH" as "CASH" | "BANK_TRANSFER" | "MOBILE_WALLET" | "CARD" | "OTHER",
    paymentStatus: "COLLECT" as "PAID" | "COLLECT" | "UNPAID",
    note: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const set = (k: keyof typeof c, v: string) => {
    setC((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };

  const save = () =>
    start(async () => {
      setError("");
      let res;
      try {
        res = await createDeliveryAction({ ...request, customer: c });
      } catch {
        setError("Not saved — no answer from the server. Check the internet and press Save again (it will not be saved twice).");
        return;
      }
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setError(res.error);
        if (res.pricesChanged) onPricesChanged();
        return;
      }
      const slip: SlipData = {
        storeName: printInfo.storeName,
        branchName: printInfo.branchName,
        branchAddress: printInfo.branchAddress,
        branchPhone: printInfo.branchPhone,
        orderNo: res.order.orderNo,
        dateTime: new Date().toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }),
        service: serviceName(c.service, c.serviceOther),
        rider: [c.riderName, c.riderPhone].filter(Boolean).join(" ") || null,
        customerName: c.customerName,
        customerPhone: c.customerPhone,
        receiverPhone: c.receiverPhone || null,
        address: c.address,
        locationUrl: c.locationUrl || null,
        items: lines,
        total: formatRs(res.order.grandTotal, { symbol: false }),
        paymentStatus: c.paymentStatus,
        paymentMethod: METHOD_LABEL[c.paymentMethod],
        note: c.note || null,
      };
      onSaved({
        id: res.order.id,
        orderNo: res.order.orderNo,
        total: res.order.grandTotal,
        duplicate: res.order.duplicate,
        slip,
        riderText: riderText({ ...c, orderNo: res.order.orderNo, storeName: printInfo.storeName, branchName: printInfo.branchName, pickupLocationUrl: printInfo.pickupLocationUrl, total: slip.total }),
      });
    });

  const err = (k: string) => errors[k] || undefined;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/50 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !pending && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Delivery details" className="max-h-[94dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-navy-900">Delivery order · {formatRs(total)}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-full hover:bg-navy-100">
            ✕
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          className="space-y-3"
          noValidate
        >
          <fieldset className="space-y-3">
            <legend className="text-xs font-bold tracking-wider text-muted uppercase">Customer</legend>
            <div>
              <label className={label}>
                Name
                <input
                  autoFocus
                  className={field}
                  value={c.customerName}
                  onChange={(e) => set("customerName", e.target.value)}
                  aria-invalid={!!err("customerName")}
                  aria-describedby={err("customerName") ? "err-customerName" : undefined}
                  autoComplete="off"
                />
              </label>
              <FieldError id="err-customerName" msg={err("customerName")} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={label}>
                  Phone
                  <input
                    className={field}
                    inputMode="tel"
                    value={c.customerPhone}
                    onChange={(e) => set("customerPhone", e.target.value)}
                    placeholder="0300 1234567"
                    aria-invalid={!!err("customerPhone")}
                    aria-describedby={err("customerPhone") ? "err-customerPhone" : undefined}
                  />
                </label>
                <FieldError id="err-customerPhone" msg={err("customerPhone")} />
              </div>
              <div>
                <label className={label}>
                  Receiver phone <span className="font-normal text-muted">(if different)</span>
                  <input
                    className={field}
                    inputMode="tel"
                    value={c.receiverPhone}
                    onChange={(e) => set("receiverPhone", e.target.value)}
                    aria-invalid={!!err("receiverPhone")}
                    aria-describedby={err("receiverPhone") ? "err-receiverPhone" : undefined}
                  />
                </label>
                <FieldError id="err-receiverPhone" msg={err("receiverPhone")} />
              </div>
            </div>
            <div>
              <label className={label}>
                Delivery address
                <textarea
                  className={`${field} h-auto py-2`}
                  rows={2}
                  value={c.address}
                  onChange={(e) => set("address", e.target.value)}
                  placeholder="House, street, area, landmark"
                  aria-invalid={!!err("address")}
                  aria-describedby={err("address") ? "err-address" : undefined}
                />
              </label>
              <FieldError id="err-address" msg={err("address")} />
            </div>
            <div>
              <label className={label}>
                Location link <span className="font-normal text-muted">(Google Maps → Share, or WhatsApp location)</span>
                <div className="flex gap-2">
                  <input
                    className={field}
                    type="url"
                    inputMode="url"
                    value={c.locationUrl}
                    onChange={(e) => set("locationUrl", e.target.value.trim())}
                    placeholder="https://maps.app.goo.gl/…"
                    aria-invalid={!!err("locationUrl")}
                    aria-describedby={err("locationUrl") ? "err-locationUrl" : undefined}
                  />
                  {/^https?:\/\//.test(c.locationUrl) && (
                    <a href={c.locationUrl} target="_blank" rel="noopener noreferrer" className="mt-1 grid h-11 shrink-0 place-items-center rounded-lg border border-line px-3 text-sm font-semibold">
                      Open
                    </a>
                  )}
                </div>
              </label>
              <FieldError id="err-locationUrl" msg={err("locationUrl")} />
            </div>
          </fieldset>

          <fieldset className="space-y-3 border-t border-line pt-3">
            <legend className="text-xs font-bold tracking-wider text-muted uppercase">Delivery</legend>
            <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Delivery service">
              {SERVICES.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={c.service === s}
                  onClick={() => set("service", s)}
                  className="h-11 rounded-lg border border-line text-sm font-semibold aria-checked:border-navy-900 aria-checked:bg-navy-900 aria-checked:text-white"
                >
                  {SERVICE_LABEL[s]}
                </button>
              ))}
            </div>
            {c.service === "OTHER" && (
              <div>
                <label className={label}>
                  Service name
                  <input
                    className={field}
                    value={c.serviceOther}
                    onChange={(e) => set("serviceOther", e.target.value)}
                    aria-invalid={!!err("serviceOther")}
                    aria-describedby={err("serviceOther") ? "err-serviceOther" : undefined}
                  />
                </label>
                <FieldError id="err-serviceOther" msg={err("serviceOther")} />
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={label}>
                Rider name <span className="font-normal text-muted">(optional)</span>
                <input className={field} value={c.riderName} onChange={(e) => set("riderName", e.target.value)} />
              </label>
              <div>
                <label className={label}>
                  Rider phone <span className="font-normal text-muted">(optional)</span>
                  <input
                    className={field}
                    inputMode="tel"
                    value={c.riderPhone}
                    onChange={(e) => set("riderPhone", e.target.value)}
                    aria-invalid={!!err("riderPhone")}
                    aria-describedby={err("riderPhone") ? "err-riderPhone" : undefined}
                  />
                </label>
                <FieldError id="err-riderPhone" msg={err("riderPhone")} />
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-3 border-t border-line pt-3">
            <legend className="text-xs font-bold tracking-wider text-muted uppercase">Payment</legend>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment status">
              {(["COLLECT", "PAID", "UNPAID"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={c.paymentStatus === p}
                  onClick={() => set("paymentStatus", p)}
                  className="h-11 rounded-lg border border-line px-1 text-sm font-semibold aria-checked:border-navy-900 aria-checked:bg-navy-900 aria-checked:text-white"
                >
                  {PAY_STATUS_LABEL[p]}
                </button>
              ))}
            </div>
            <label className={label}>
              Method
              <select className={field} value={c.paymentMethod} onChange={(e) => set("paymentMethod", e.target.value)}>
                {Object.entries(METHOD_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Note <span className="font-normal text-muted">(optional, printed on the slip)</span>
              <input className={field} value={c.note} onChange={(e) => set("note", e.target.value)} />
            </label>
          </fieldset>

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
              {error}
            </p>
          )}
          {!online && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Delivery orders need internet. Connect and try again.</p>}
          <button type="submit" disabled={pending || !online} className="h-14 w-full rounded-xl bg-brand-red text-lg font-extrabold text-white disabled:opacity-40">
            {pending ? "Saving…" : "Save order & make slip"}
          </button>
        </form>
      </div>
    </div>
  );
}

export function DeliveryDone({ data, onNew }: { data: DeliveryDoneData; onNew: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Enter" && !(e.target as HTMLElement).closest("button") && onNew();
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
          {data.slip.service} · {data.slip.paymentStatus === "COLLECT" ? "Rider collects cash" : PAY_STATUS_LABEL[data.slip.paymentStatus]}
        </p>
        <PrintButtons className="mt-4" label="Print rider slip" node={(mm) => <SlipPaper data={data.slip} mm={mm} />} bytes={(w, cut) => escpos(slipLines(data.slip, w), { cut })} />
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
          New delivery order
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
